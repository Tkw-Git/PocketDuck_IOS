// Bank / e-wallet notification capture → Review queue.
// The native listener (modules/notification-capture) queues notifications from the apps you allow, even when
// PocketDuck is closed. This file reads that queue, reads each one (lib/notifParse.ts), adds drafts, and only then
// removes it from the queue.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import { accessState, ackQueue, appLabel, captureAvailable, hasAccess, peekQueue, postTestAlert, requestRebind, seenPackages, setAllowedPackages, type CapturedNotification } from '../../modules/notification-capture';
import { findTransferPair, parseNotification, whenOf, type PairCandidate } from '../lib/notifParse';
import { findDuplicate, type DraftTxn } from '../lib/ocr';
import { merchantKey } from '../lib/merchant';
import { existingFor } from './scan';
import { providerFor } from '../lib/banks';
import { isResettingData } from './resetState';

/**
 * Apps offered first. Package names are only shown when that app is installed on this phone
 * (Android confirms the name), so a wrong guess here simply doesn't appear. Others show up under
 * "Other apps seen" once they post a notification with an RM amount.
 */
const SUGGESTED_APPS: { package: string; label: string; provider: string }[] = [
  { package: 'my.rytbank.app', label: 'Ryt Bank', provider: 'ryt' },
  { package: 'my.com.tngdigital.ewallet', label: 'TNG eWallet', provider: 'tng' },
  { package: 'com.maybank2u.life', label: 'MAE by Maybank2u', provider: 'maybank' },
  { package: 'com.maybank2u.m2umobile', label: 'Maybank2u', provider: 'maybank' },
  { package: 'com.cimb.cimbocto', label: 'CIMB OCTO', provider: 'cimb' },
  { package: 'my.com.gxbank.app', label: 'GXBank', provider: 'gxbank' },
  { package: 'my.com.myboost', label: 'Boost', provider: 'boost' },
  { package: 'com.rhbgroup.rhbmobilebanking', label: 'RHB Mobile Banking', provider: 'rhb' },
  { package: 'com.pbb.mypb', label: 'MyPB by Public Bank', provider: 'publicbank' },
  { package: 'my.com.hongleongconnect.mobileconnect', label: 'HLB Connect', provider: 'hongleong' },
  { package: 'com.hongleong.hlb.connect', label: 'HLB Connect', provider: 'hongleong' },
  { package: 'com.ambank.ambankonline', label: 'AmOnline', provider: 'ambank' },
  { package: 'com.bsn.mybsn', label: 'MyBSN', provider: 'bsn' },
  { package: 'com.tpaay.bigpay', label: 'BigPay', provider: 'bigpay' },
  { package: 'com.shopee.my', label: 'Shopee (ShopeePay)', provider: 'shopeepay' },
  { package: 'com.grabtaxi.passenger', label: 'Grab (GrabPay)', provider: 'grabpay' },
  { package: 'co.myboostbank.boostberhad', label: 'Boost Bank', provider: 'boostbank' },
  { package: 'com.personal.adb', label: 'AEON Bank', provider: 'aeonbank' },
  { package: 'com.uob.mightymy', label: 'UOB TMRW', provider: 'uob' },
];

export interface NotifApp {
  package: string;
  label: string;
  installed: boolean;
  /** Bank / e-wallet key from lib/banks.ts, when PocketDuck knows which one this app belongs to. */
  provider: string | null;
}

type NotifLink = { package: string; label: string; account_id: string };
const now = () => new Date().toISOString();

export function notifStatus() {
  return { available: captureAvailable(), access: hasAccess(), state: accessState() };
}

/** On app start: if access is on, ask Android to (re)connect the listener — it can stay disconnected after an update. */
export function reconnectListener() {
  if (captureAvailable() && hasAccess()) requestRebind();
}

/** Setup checklist step 4: post a fake RM1.00 payment notification; it should land in the Review queue. */
export function sendTestNotification(): boolean {
  // If Android dropped the listener (battery saver, app update), ask it to reconnect before the test arrives.
  reconnectListener();
  return postTestAlert();
}

export async function notificationOptions(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<NotifLink & { enabled: number }>(
    'SELECT package,label,account_id,enabled FROM notif_apps WHERE deleted_at IS NULL ORDER BY updated_at DESC',
  );
  const seen = seenPackages();
  const byPkg = new Map<string, NotifApp>();
  const add = (pkg: string, label: string) => {
    if (byPkg.has(pkg)) return;
    const installedLabel = appLabel(pkg);
    byPkg.set(pkg, {
      package: pkg,
      label: SUGGESTED_APPS.find((a) => a.package === pkg)?.label ?? installedLabel ?? seen[pkg]?.label ?? label,
      installed: installedLabel !== null || !!seen[pkg],
      provider: SUGGESTED_APPS.find((a) => a.package === pkg)?.provider ?? providerFor({ name: installedLabel ?? seen[pkg]?.label ?? label })?.key ?? null,
    });
  };
  for (const a of SUGGESTED_APPS) add(a.package, a.label);
  for (const r of rows) add(r.package, r.label);
  for (const pkg of Object.keys(seen)) add(pkg, pkg);
  const apps = [...byPkg.values()];
  // Only accounts that are one of the supported banks / e-wallets (or already linked to an app) get a row.
  const supported = new Set(apps.map((a) => a.provider).filter(Boolean));
  const accounts = (await repo.listAccounts(db)).filter((a) => {
    const key = providerFor(a)?.key;
    return (!!key && supported.has(key)) || rows.some((r) => r.enabled && r.account_id === a.id);
  });
  const links = rows.filter((r) => r.enabled && accounts.some((a) => a.id === r.account_id));
  const preferred = new Map(accounts.map((a) => [a.id, rows.find((r) => r.account_id === a.id)?.package]));
  return { apps, accounts, links, preferred };
}

export async function saveNotificationSource(db: SQLiteDatabase, accountId: string, app: NotifApp | null, enabled: boolean) {
  await db.withTransactionAsync(async () => {
    const t = now();
    await db.runAsync('UPDATE notif_apps SET enabled = 0 WHERE account_id = ? AND enabled = 1', [accountId]);
    if (app) await db.runAsync(
      `INSERT INTO notif_apps (package,label,enabled,account_id,created_at,updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(package,account_id) DO UPDATE SET label=excluded.label, enabled=excluded.enabled, updated_at=excluded.updated_at, deleted_at=NULL`,
      [app.package, app.label, enabled ? 1 : 0, accountId, t, t],
    );
  });
  await syncAllowed(db);
}

function enabledLinks(db: SQLiteDatabase) {
  return db.getAllAsync<NotifLink>(
    `SELECT n.package,n.label,n.account_id FROM notif_apps n JOIN accounts a ON a.id = n.account_id
     WHERE n.enabled = 1 AND n.deleted_at IS NULL AND a.deleted_at IS NULL AND a.archived = 0`,
  );
}

/** Tell the native listener which apps to keep. */
export async function syncAllowed(db: SQLiteDatabase) {
  const rows = await enabledLinks(db);
  if (!isResettingData()) setAllowedPackages([...new Set(rows.map((r) => r.package))]);
  return rows;
}

/** Result of the last setup test, or null if none arrived yet. */
export async function lastTestResult(db: SQLiteDatabase): Promise<{ at: number; ok: boolean; amount: number | null; merchant: string | null } | null> {
  const v = await repo.getSetting(db, 'notif_test_result');
  try {
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

export function recentNotifLog(db: SQLiteDatabase, limit = 30) {
  return db.getAllAsync<{ id: string; package: string; title: string | null; text: string | null; posted_at: string; suggested_id: string | null }>(
    'SELECT * FROM notif_log WHERE deleted_at IS NULL ORDER BY posted_at DESC LIMIT ?',
    [limit],
  );
}

let ingesting: Promise<number> | null = null;
let again = false;

/** Drain captured notifications into the Review queue. Returns how many drafts were added. */
export function ingestNotifications(db: SQLiteDatabase): Promise<number> {
  if (!captureAvailable() || isResettingData()) return Promise.resolve(0);
  if (ingesting) {
    // A pull is already running and may have read the queue before this new alert landed: read it once more after.
    again = true;
    return ingesting;
  }
  ingesting = (async () => {
    let added = 0;
    do {
      again = false;
      added += await run(db);
    } while (again && !isResettingData());
    return added;
  })().finally(() => {
    ingesting = null;
  });
  return ingesting;
}

export const pendingNotificationIngest = () => ingesting;

async function run(db: SQLiteDatabase): Promise<number> {
  const links = await syncAllowed(db);
  // Read the phone-side queue without emptying it. Each notification leaves the queue only once it is saved,
  // so an error on one (or the app closing part-way) doesn't lose the others: they are read on the next pull.
  const items = peekQueue();
  // Raw text is kept 30 days for fixing the readers, then removed.
  await db.runAsync('DELETE FROM notif_log WHERE posted_at < ?', [new Date(Date.now() - 30 * 86_400_000).toISOString()]);
  if (!items.length) return 0;
  const memory = await repo.merchantMemory(db);
  let added = 0;
  for (const n of items) {
    try {
      const matches = links.filter((link) => link.package === n.package);
      if (n.test || matches.length) added += await one(db, n, matches, memory);
      if (n.id) ackQueue([n.id]);
    } catch {
      // Stays in the queue and is tried again on the next pull (one() skips it if it was saved after all).
    }
  }
  return added;
}

async function one(db: SQLiteDatabase, n: CapturedNotification, links: NotifLink[], memory: Map<string, string>): Promise<number> {
  const postedAt = new Date(n.postedAt).toISOString();
  // Already read on an earlier pull (the app closed before the queue heard back): don't add it twice.
  const done = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM notif_log WHERE package = ? AND posted_at = ? AND COALESCE(title,'') = ? AND COALESCE(text,'') = ? LIMIT 1",
    [n.package, postedAt, n.title ?? '', n.text ?? ''],
  );
  if (done) return 0;
  // The raw log row is written last, once the notification is fully handled: it is what marks it as read.
  const log = (suggestedId: string | null) => {
    const t = now();
    return db.runAsync('INSERT INTO notif_log (id,package,title,text,posted_at,suggested_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)', [
      repo.uid(), n.package, n.title, n.text, postedAt, suggestedId, t, t,
    ]);
  };
  const parsed = parseNotification(n.title, n.text);
  if (n.test) {
    // The setup test proves capture + reading work; it doesn't go into the Review queue.
    await repo.setSetting(db, 'notif_test_result', JSON.stringify({ at: n.postedAt, ok: !!parsed, amount: parsed?.amount ?? null, merchant: parsed?.merchant ?? null }));
    await log(null);
    return 0;
  }
  if (!parsed) {
    await log(null);
    return 0;
  }

  const { date, time } = whenOf(n.postedAt);
  const label = links[0]?.label ?? n.label ?? n.package;
  const accountId = links.length === 1 ? links[0].account_id : null;
  const merchant = parsed.merchant || (parsed.kind === 'income' ? 'Money in' : label);
  const key = merchantKey(merchant);
  const draft: DraftTxn = {
    type: parsed.kind === 'expense' ? 'expense' : 'income',
    amount: parsed.amount,
    date,
    time,
    merchant,
    merchantKey: key,
    categoryId: parsed.kind === 'reload' ? null : memory.get(key) ?? null,
    note: null,
    method: label,
  };
  const notif = { package: n.package, label, postedAt: n.postedAt, kind: parsed.kind };

  // Two sides of one transfer between your own accounts (bank → e-wallet reload): merge into one draft.
  const pending = await pendingNotifDrafts(db);
  const pair = findTransferPair(
    { id: 'new', kind: parsed.kind, amount: parsed.amount, accountId, postedAt: n.postedAt },
    pending.map((p) => p.candidate),
  );
  if (pair && accountId) {
    const other = pending.find((p) => p.candidate.id === pair.id)!;
    const out = parsed.kind === 'expense';
    const from = out ? accountId : other.candidate.accountId!;
    const to = out ? other.candidate.accountId! : accountId;
    const payload: repo.SuggestionPayload = {
      ...other.payload,
      merchant: 'Transfer',
      merchantKey: '',
      categoryId: null,
      accountId: from,
      transfer: { from, to },
      notif: other.payload.notif,
    };
    await repo.updateSuggestion(db, other.id, payload);
    await log(other.id);
    return 0;
  }

  const dup = findDuplicate(draft, await existingFor(db, [draft]));
  const batch = await repo.addSuggestions(db, 'notification', [{ payload: { ...draft, accountId, notif }, duplicateOf: dup }], null);
  await log(batch);
  return 1;
}

async function pendingNotifDrafts(db: SQLiteDatabase) {
  const since = Date.now() - 15 * 60_000;
  const list = (await repo.listSuggestions(db)).filter((s) => s.source === 'notification' && s.payload.notif && !s.payload.transfer && s.payload.notif.postedAt >= since);
  return list.map((s) => ({
    id: s.id,
    payload: s.payload,
    candidate: { id: s.id, kind: s.payload.notif!.kind, amount: s.payload.amount, accountId: s.payload.accountId ?? null, postedAt: s.payload.notif!.postedAt } as PairCandidate,
  }));
}

/** Text shared from another app ("You have paid RM12.50 to ZUS Coffee") → one draft in the Review queue. */
export async function addSharedText(db: SQLiteDatabase, text: string): Promise<{ amount: number; merchant: string } | null> {
  const parsed = parseNotification('', text);
  if (!parsed) return null;
  const { date, time } = whenOf(Date.now());
  const memory = await repo.merchantMemory(db);
  const merchant = parsed.merchant || (parsed.kind === 'income' ? 'Money in' : 'Shared payment');
  const key = merchantKey(merchant);
  const draft: DraftTxn = {
    type: parsed.kind === 'expense' ? 'expense' : 'income',
    amount: parsed.amount,
    date,
    time,
    merchant,
    merchantKey: key,
    categoryId: parsed.kind === 'reload' ? null : memory.get(key) ?? null,
    note: text.length > 200 ? `${text.slice(0, 197)}…` : text,
    method: null,
  };
  const dup = findDuplicate(draft, await existingFor(db, [draft]));
  const accountId = await repo.getSetting(db, 'last_account');
  await repo.addSuggestions(db, 'shared-text', [{ payload: { ...draft, accountId }, duplicateOf: dup }], null);
  return { amount: parsed.amount, merchant: parsed.merchant };
}
