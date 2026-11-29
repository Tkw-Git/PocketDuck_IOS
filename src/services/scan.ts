// Scan pipeline.
//  1. prepareImage: downscale and re-encode as JPEG (drops EXIF such as GPS location).
//  2. readOnPhone: ML Kit OCR + bill finder rules (free, offline) when this build has ML Kit.
//  3. aiExtract: the AI reads the image + OCR text (only when asked, or "Always AI").
//  4. scanToReview: several images / screenshots straight to the Review queue.
import { Image } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Directory, File, Paths } from 'expo-file-system';
import * as repo from '../db/repo';
import { aiReady, loadAiConfig, providerName, runVisionReply, type AiConfig, type AiProvider } from './ai';
import { imageKey } from '../lib/aiUsage';
import { readText, type OcrResult } from './ocr';
import { buildPrompt, checkReceipt, draftsFromExtract, findDuplicate, normaliseExtract, parseModelJson, type DraftTxn, type Extract, type ScanKind } from '../lib/ocr';
import { billDraft, findBill, type BillGuess } from '../lib/billFinder';
import { toCents } from '../lib/money';
import { today } from '../lib/dates';

export interface Prepared {
  uri: string;
  base64: string;
}

const MAX_SIDE = 1600;

const sizeOf = (uri: string) =>
  new Promise<{ width: number; height: number } | null>((resolve) => Image.getSize(uri, (width, height) => resolve({ width, height }), () => resolve(null)));

export async function prepareImage(uri: string, width?: number, height?: number): Promise<Prepared> {
  const size = width && height ? { width, height } : await sizeOf(uri);
  const ctx = ImageManipulator.manipulate(uri);
  if (size && (size.width > MAX_SIDE || size.height > MAX_SIDE)) {
    if (size.width >= size.height) ctx.resize({ width: MAX_SIDE });
    else ctx.resize({ height: MAX_SIDE });
  }
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
  if (!out.base64) throw new Error('Could not read the image');
  return { uri: out.uri, base64: out.base64 };
}

/** Keep a copy of the image with the app's data so it survives cache clean-up. */
export function keepImage(uri: string): string | null {
  try {
    const dir = new Directory(Paths.document, 'scans');
    if (!dir.exists) dir.create();
    const dest = new File(dir, `${repo.uid()}.jpg`);
    new File(uri).copy(dest);
    return dest.uri;
  } catch {
    return null;
  }
}

/** Delete a kept scan image from the phone (only files in the app's own `scans` folder). */
export function dropImage(uri: string | null) {
  if (!uri || !uri.includes('/scans/')) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}

export interface PhoneRead {
  ocr: OcrResult | null; // null = no ML Kit in this build
  bill: BillGuess | null;
  draft: DraftTxn | null;
  known: boolean; // shop already in merchant memory
  error: string | null;
}

/** Free, offline read: ML Kit text + bill finder rules. */
export async function readOnPhone(db: SQLiteDatabase, prepared: Prepared): Promise<PhoneRead> {
  let ocr: OcrResult | null = null;
  try {
    ocr = await readText(prepared.uri);
  } catch (e) {
    return { ocr: null, bill: null, draft: null, known: false, error: `Couldn't read the image on the phone (${(e as Error).message}).` };
  }
  if (!ocr) return { ocr: null, bill: null, draft: null, known: false, error: null };
  if (!ocr.text.trim()) return { ocr, bill: null, draft: null, known: false, error: 'No text found in this image.' };
  const bill = findBill(ocr.lines, today());
  const { draft, known } = billDraft(bill, today(), await repo.merchantMemory(db));
  return { ocr, bill, draft, known, error: null };
}

export interface AiRead {
  extract: Extract;
  drafts: DraftTxn[];
  warning: string | null;
  provider: AiProvider | null; // who read it
  cached: boolean; // true = a saved read of this same image, no new AI use
  switchNote: string | null; // e.g. "Gemini hit its limit, so Groq read this."
}

/**
 * AI read of one image (plus the OCR text, when the phone has it). Every good reply is saved by image
 * fingerprint, so the same image is never paid for twice; `fresh` (Retry) asks the AI again.
 */
export async function aiExtract(db: SQLiteDatabase, cfg: AiConfig, prepared: Prepared, ocrText: string | null, kind: ScanKind | 'auto', fresh = false): Promise<AiRead> {
  const [cats, memory] = await Promise.all([repo.listCategories(db), repo.merchantMemory(db)]);
  const catIds = new Set(cats.map((c) => c.id));
  const key = imageKey(prepared.base64, kind);
  const read = (reply: string) => {
    const extract = normaliseExtract(parseModelJson(reply), catIds);
    const warning = extract.kind === 'receipt' ? checkReceipt(extract).message : null;
    return { extract, drafts: draftsFromExtract(extract, today(), memory), warning };
  };
  if (!fresh) {
    const hit = await repo.getAiCache(db, key).catch(() => null);
    if (hit) {
      try {
        return { ...read(hit.reply), provider: hit.provider as AiProvider, cached: true, switchNote: null };
      } catch {
        await repo.dropAiCache(db, key).catch(() => {});
      }
    }
  }
  const notReady = aiReady(cfg);
  if (notReady) throw new Error(notReady);
  const prompt = buildPrompt(kind, cats.map((c) => ({ id: c.id, name: c.name, kind: c.kind })), today());
  const r = await runVisionReply(cfg, prompt, prepared.base64, 'image/jpeg', ocrText, db);
  const out = read(r.text); // throws on a reply that isn't usable, so it is never saved
  await repo.putAiCache(db, key, r.provider, r.text).catch(() => {});
  const switchNote = r.switchedFrom.length
    ? `${r.switchedFrom.map(providerName).join(' and ')} hit ${r.switchedFrom.length > 1 ? 'their limits' : 'its limit'}, so ${providerName(r.provider)} read this.`
    : null;
  return { ...out, provider: r.provider, cached: false, switchNote };
}

/** Saves the receipt (image, items, totals) so the transaction can show it. */
export async function saveReceiptFor(db: SQLiteDatabase, imageUri: string | null, extract: Extract | null, ocrText: string | null, total: number): Promise<string> {
  if (extract?.kind === 'receipt') {
    const c = (v: number | null) => (v === null ? null : toCents(v));
    return repo.saveReceipt(db, {
      imageUri,
      raw: extract,
      merchant: extract.merchant,
      subtotal: c(extract.subtotal),
      service: c(extract.service_charge),
      tax: c(extract.tax),
      discount: c(extract.discount),
      total: c(extract.total),
      items: extract.items.map((i) => ({ name: i.name, qty: i.qty, amount: toCents(i.amount) })),
    });
  }
  if (extract?.kind === 'screenshot') {
    // E-wallet / bank screenshot: keep the image (and that AI read it) so it shows in Receipt history.
    return repo.saveReceipt(db, { imageUri, raw: { kind: 'screenshot' }, merchant: null, subtotal: null, service: null, tax: null, discount: null, total: null, items: [] });
  }
  return repo.saveReceipt(db, { imageUri, raw: { ocr: ocrText }, merchant: null, subtotal: null, service: null, tax: null, discount: null, total, items: [] });
}

export async function existingFor(db: SQLiteDatabase, drafts: DraftTxn[]) {
  if (!drafts.length) return [];
  const dates = drafts.map((d) => d.date).sort();
  return (await repo.listTransactions(db, { from: dates[0], to: dates[dates.length - 1] })).map((t) => ({
    id: t.id,
    amount: t.amount,
    date: t.date,
    merchantKey: t.merchant_key,
    time: t.time,
  }));
}

export interface ScanResult {
  batchId: string | null;
  count: number;
  duplicates: number;
  warning: string | null;
}

/**
 * One image straight to the Review queue (several screenshots, several shared images).
 * Uses AI when `useAi` and AI is set up; otherwise the free phone read (receipts only).
 */
export async function scanToReview(
  db: SQLiteDatabase,
  img: { uri: string; width?: number; height?: number },
  kind: ScanKind | 'auto',
  accountId: string | null,
  useAi: boolean,
): Promise<ScanResult> {
  const cfg = await loadAiConfig(db);
  const prepared = await prepareImage(img.uri, img.width, img.height);
  const phone = await readOnPhone(db, prepared);
  const canAi = useAi && !aiReady(cfg);

  let drafts: DraftTxn[] = [];
  let extract: Extract | null = null;
  let warning: string | null = null;
  if (canAi) {
    const r = await aiExtract(db, cfg, prepared, phone.ocr?.text ?? null, kind);
    ({ extract, drafts, warning } = r);
  } else if (phone.draft && phone.bill?.total && !phone.bill.looksLikeList) {
    drafts = [phone.draft];
    warning = phone.bill.confidence === 'low' ? phone.bill.notes.join(' ') : null;
  } else if (!phone.ocr) {
    throw new Error(aiReady(cfg) ?? 'Turn on AI to read this image.');
  } else {
    throw new Error(phone.bill?.looksLikeList ? 'This looks like a transaction history: it needs AI to read every row.' : phone.error ?? "Couldn't find a bill in this image.");
  }
  if (!drafts.length) return { batchId: null, count: 0, duplicates: 0, warning: 'No transactions found in this image.' };

  const imageUri = keepImage(prepared.uri);
  const receiptId = await saveReceiptFor(db, imageUri, extract, phone.ocr?.text ?? null, drafts[0].amount);
  const existing = await existingFor(db, drafts);
  let duplicates = 0;
  const items = drafts.map((d) => {
    const dup = findDuplicate(d, existing);
    if (dup) duplicates++;
    return { payload: { ...d, accountId, receiptId, warning: extract?.kind === 'screenshot' ? null : warning }, duplicateOf: dup };
  });
  const batchId = await repo.addSuggestions(db, extract?.kind ?? 'receipt', items, imageUri);
  return { batchId, count: drafts.length, duplicates, warning };
}
