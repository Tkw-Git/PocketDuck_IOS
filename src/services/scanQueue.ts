// Scan inbox runner: shared images become `scan_jobs` rows and are read one at a time (ML Kit on a phone),
// so every image shows its own progress and result, and unfinished work resumes after the app is closed.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import { aiReady, loadAiConfig } from './ai';
import { aiExtract, existingFor, keepImage, prepareImage, readOnPhone, saveReceiptFor } from './scan';
import { notAutoAddedBecause, sureEnough } from '../lib/billFinder';
import { findDuplicate, type DraftTxn } from '../lib/ocr';
import { planJob, resumeStep, type JobDetail, type JobResult, type JobStep } from '../lib/scanJobs';
import { isResettingData } from './resetState';

export interface ScanJob {
  id: string;
  batch_id: string;
  image_uri: string;
  width: number | null;
  height: number | null;
  source: string;
  step: JobStep;
  result: JobResult | null;
  detail: JobDetail;
  suggested_id: string | null;
  txn_id: string | null;
  created_at: string;
}

type Row = Omit<ScanJob, 'detail'> & { detail: string | null };
const parse = (r: Row): ScanJob => {
  let detail: JobDetail = {};
  try {
    detail = r.detail ? JSON.parse(r.detail) : {};
  } catch {
    detail = {};
  }
  return { ...r, detail };
};

// ---------- change notifications (screens re-read the jobs when this ticks) ----------
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
export function subscribeJobs(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const jobsVersion = () => version;

const now = () => new Date().toISOString();

async function update(db: SQLiteDatabase, id: string, fields: Partial<Omit<ScanJob, 'detail'>> & { detail?: JobDetail }) {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (!keys.length) return;
  const values = keys.map((k) => (k === 'detail' ? JSON.stringify(fields.detail) : (fields[k] as string | number | null)));
  await db.runAsync(`UPDATE scan_jobs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...values, now(), id]);
  emit();
}

// ---------- queue ----------
export async function enqueue(
  db: SQLiteDatabase,
  images: { uri: string; width?: number; height?: number }[],
  source = 'share',
  opts: { forceAi?: boolean } = {},
): Promise<string> {
  if (isResettingData()) throw new Error('PocketDuck is deleting local data.');
  const batch = repo.uid();
  const base = Date.now();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < images.length; i++) {
      // Distinct, ordered timestamps keep the images in the order they were shared.
      const t = new Date(base + i).toISOString();
      const id = repo.uid();
      // Screenshots picked on the Scan screen are transaction lists: read them with AI straight away.
      if (opts.forceAi) forced.add(id);
      await db.runAsync(
        'INSERT INTO scan_jobs (id,batch_id,image_uri,width,height,source,step,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [id, batch, images[i].uri, images[i].width ?? null, images[i].height ?? null, source, 'waiting', t, t],
      );
    }
  });
  emit();
  kick(db);
  return batch;
}

export async function listBatch(db: SQLiteDatabase, batchId: string): Promise<ScanJob[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM scan_jobs WHERE batch_id = ? AND deleted_at IS NULL ORDER BY created_at', [batchId]);
  return rows.map(parse);
}

/** The newest batch (for Home's progress bar and opening the inbox without a batch id). */
export async function latestBatchId(db: SQLiteDatabase): Promise<string | null> {
  const r = await db.getFirstAsync<{ batch_id: string }>('SELECT batch_id FROM scan_jobs WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1');
  return r?.batch_id ?? null;
}

/** On app start: restart jobs cut off half-way, drop finished jobs older than a week, and run what's waiting. */
export async function resumeJobs(db: SQLiteDatabase) {
  const stuck = await db.getAllAsync<{ id: string; step: JobStep }>("SELECT id, step FROM scan_jobs WHERE step NOT IN ('waiting','done') AND deleted_at IS NULL");
  for (const j of stuck) await db.runAsync('UPDATE scan_jobs SET step = ? WHERE id = ?', [resumeStep(j.step), j.id]);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  await db.runAsync("DELETE FROM scan_jobs WHERE step = 'done' AND created_at < ?", [weekAgo]);
  emit();
  kick(db);
}

const forced = new Set<string>(); // jobs the user asked to read with AI
let running: Promise<void> | null = null;
export const pendingScanRun = () => running;
export function scansWereCleared() {
  forced.clear();
  emit();
}

export function kick(db: SQLiteDatabase) {
  if (running || isResettingData()) return;
  running = (async () => {
    try {
      while (!isResettingData()) {
        const row = await db.getFirstAsync<Row>("SELECT * FROM scan_jobs WHERE step = 'waiting' AND deleted_at IS NULL ORDER BY created_at LIMIT 1");
        if (!row) break;
        await runJob(db, parse(row)).catch((e) => finish(db, row.id, 'failed', { reason: short((e as Error).message) }));
      }
    } finally {
      running = null;
      emit();
    }
    if (isResettingData()) return;
    // A share may have arrived between the last check and clearing the runner.
    const more = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM scan_jobs WHERE step = 'waiting' AND deleted_at IS NULL");
    if (more?.n) kick(db);
  })();
}

const short = (msg: string) => (msg.length > 90 ? `${msg.slice(0, 87)}…` : msg);

function finish(db: SQLiteDatabase, id: string, result: JobResult, detail: JobDetail, extra: { txn_id?: string | null; suggested_id?: string | null } = {}) {
  return update(db, id, { step: 'done', result, detail, ...extra });
}

async function defaultAccount(db: SQLiteDatabase): Promise<string | null> {
  const [last, accounts] = await Promise.all([repo.getSetting(db, 'last_account'), repo.listAccounts(db)]);
  return accounts.find((a) => a.id === last)?.id ?? accounts[0]?.id ?? null;
}

async function runJob(db: SQLiteDatabase, job: ScanJob) {
  const forceAi = forced.delete(job.id);
  await update(db, job.id, { step: 'reading', result: null });
  const cfg = await loadAiConfig(db);
  const aiOk = !aiReady(cfg) && cfg.shareMode !== 'ocr';

  let prepared;
  try {
    prepared = await prepareImage(job.image_uri, job.width ?? undefined, job.height ?? undefined);
  } catch {
    return finish(db, job.id, 'failed', { reason: "Couldn't open this image. Share it again." });
  }
  // The prepared copy lives in the app's cache, so the thumbnail keeps working after the share is gone.
  await update(db, job.id, { image_uri: prepared.uri });
  const phone = await readOnPhone(db, prepared);

  await update(db, job.id, { step: 'finding' });
  const accountId = await defaultAccount(db);
  const bill = phone.bill;
  const draft = phone.draft;
  const hasBill = !!(draft && bill?.total && !bill.looksLikeList);
  const dupId = hasBill ? findDuplicate(draft!, await existingFor(db, [draft!])) : null;

  const plan = planJob(
    {
      ocr: !!phone.ocr,
      hasText: !!phone.ocr?.text.trim(),
      hasBill,
      looksLikeList: !!bill?.looksLikeList,
      sure: !!(bill && draft && accountId && sureEnough(bill, phone.known)),
      duplicate: !!dupId,
    },
    { aiReady: aiOk, alwaysAi: cfg.shareMode === 'always', autoAdd: cfg.autoAdd, forceAi },
  );
  const base: JobDetail = { amount: draft?.amount, merchant: draft?.merchant, date: draft?.date, accountId, canAi: aiOk };

  switch (plan.kind) {
    case 'ai': {
      await update(db, job.id, { step: 'ai' });
      try {
        const r = await aiExtract(db, cfg, prepared, phone.ocr?.text ?? null, 'auto');
        if (!r.drafts.length) return finish(db, job.id, 'failed', { ...base, reason: 'AI found no transactions' });
        const imageUri = keepImage(prepared.uri);
        const receiptId = r.extract.kind === 'screenshot' ? null : await saveReceiptFor(db, imageUri, r.extract, phone.ocr?.text ?? null, r.drafts[0].amount);
        const existing = await existingFor(db, r.drafts);
        const batch = await repo.addSuggestions(
          db,
          r.extract.kind,
          r.drafts.map((d) => ({ payload: { ...d, accountId, receiptId, warning: r.extract.kind === 'screenshot' ? null : r.warning }, duplicateOf: findDuplicate(d, existing) })),
          imageUri,
        );
        const first = r.drafts[0];
        return finish(
          db,
          job.id,
          'review',
          { ...base, amount: first.amount, merchant: first.merchant, date: first.date, count: r.drafts.length, reason: r.warning ?? 'Read by AI' },
          { suggested_id: batch },
        );
      } catch (e) {
        return finish(db, job.id, 'failed', { ...base, reason: short((e as Error).message) });
      }
    }
    case 'add': {
      const d = draft as DraftTxn;
      const imageUri = keepImage(prepared.uri);
      const receiptId = await saveReceiptFor(db, imageUri, null, phone.ocr?.text ?? null, d.amount);
      const id = await repo.saveTransaction(db, {
        type: d.type, amount: d.amount, account_id: accountId!, to_account_id: null, category_id: d.categoryId,
        date: d.date, time: d.time, merchant: d.merchant, note: d.note, source: 'receipt', receipt_id: receiptId,
      });
      return finish(db, job.id, 'added', base, { txn_id: id });
    }
    case 'review': {
      const d = draft as DraftTxn;
      const imageUri = keepImage(prepared.uri);
      const reason = (bill && notAutoAddedBecause(bill, phone.known)?.replace(/^Not added automatically: /, '')) || bill?.notes.join(' ') || 'Check the amount and date';
      const batch = await repo.addSuggestions(db, 'receipt', [{ payload: { ...d, accountId, warning: bill?.notes.join(' ') || null }, duplicateOf: null }], imageUri);
      return finish(db, job.id, 'review', { ...base, reason: capital(reason) }, { suggested_id: batch });
    }
    case 'duplicate': {
      const t = await repo.getTransaction(db, dupId!);
      return finish(db, job.id, 'duplicate', {
        ...base,
        draft,
        dup: { merchant: t?.merchant || 'a bill', amount: t?.amount ?? draft!.amount, date: t?.date ?? draft!.date },
      });
    }
    case 'fail':
      return finish(db, job.id, 'failed', { ...base, reason: plan.reason });
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- actions from the inbox ----------
export async function undoJob(db: SQLiteDatabase, job: ScanJob) {
  if (job.txn_id) await repo.deleteTransaction(db, job.txn_id);
  await update(db, job.id, { result: 'undone' });
}

export async function removeJob(db: SQLiteDatabase, job: ScanJob) {
  await update(db, job.id, { step: 'done', result: 'removed' });
}

/** "Keep anyway" on a duplicate: save the bill the phone read. */
export async function keepJob(db: SQLiteDatabase, job: ScanJob) {
  const d = job.detail.draft as DraftTxn | undefined;
  const accountId = job.detail.accountId ?? (await defaultAccount(db));
  if (!d || !accountId) return update(db, job.id, { result: 'failed', detail: { ...job.detail, reason: 'Add an account first (More → Accounts)' } });
  const imageUri = keepImage(job.image_uri);
  const receiptId = await saveReceiptFor(db, imageUri, null, null, d.amount);
  const id = await repo.saveTransaction(db, {
    type: d.type, amount: d.amount, account_id: accountId, to_account_id: null, category_id: d.categoryId,
    date: d.date, time: d.time, merchant: d.merchant, note: d.note, source: 'receipt', receipt_id: receiptId,
  });
  await update(db, job.id, { result: 'added', txn_id: id });
}

/** "Try AI": read this image again, this time with AI. */
export async function retryWithAi(db: SQLiteDatabase, job: ScanJob) {
  forced.add(job.id);
  await update(db, job.id, { step: 'waiting', result: null });
  kick(db);
}
