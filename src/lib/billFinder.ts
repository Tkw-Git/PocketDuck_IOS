// Free, offline "bill finder": picks total, date, time and shop out of the text ML Kit read on the phone.
// No AI. Items, service charge and SST are left to the AI button: receipt layouts vary too much.
import { addDays } from './dates';
import { cleanShopName, merchantKey, prettyMerchant } from './merchant';
import { monthNumber } from './months';
import type { Cents } from './money';
import type { DraftTxn } from './ocr';

/** One OCR line. The frame (pixels) is optional; with it, "TOTAL" and its amount can sit in different blocks. */
export interface OcrLine {
  text: string;
  frame?: { left: number; top: number; right: number; bottom: number };
}

export interface BillGuess {
  merchant: string | null;
  date: string | null;
  time: string | null;
  total: Cents | null;
  /** high = one clear total and a date. */
  confidence: 'high' | 'low';
  /** Plain reasons for a low confidence, shown on the card. */
  notes: string[];
  /** Many dated amounts and no TOTAL line: probably an e-wallet / bank history screenshot. */
  looksLikeList: boolean;
}

// Higher number wins. Lines matching SKIP are never a total, except the after-rounding total (checked first).
const AFTER_ROUNDING = /\btotal\s*(after\s*round\w*|rounded)\b|\brounded\s*total\b|\bjumlah\s*(selepas\s*)?(bundar|pembundaran)\w*/i;
const TOTAL_WORDS: [RegExp, number][] = [
  [AFTER_ROUNDING, 4],
  [/\b(net|grand|nett)\s*total\b|\btotal\s*(rounded|after rounding|payable|amount due|due)\b|\bamount\s*(due|payable)\b|\bjumlah\s*besar\b|\btotal\s*incl/i, 3],
  [/\btotal\s*(\(?rm\)?|amount|sales|bill)?\b|\bjumlah(\s*\(rm\))?\b|\bnet\s*amount\b|总计|合计|總計|合計|实付|應付|应付/i, 2],
  [/\b(amount|amt)\b/i, 1],
];
const SKIP =
  /\b(sub\s*-?\s*total|total\s*(qty|quantity|items?|item\(s\)|savings?|saved|discount|disc|excl\w*|before|tax|sst|gst|service|points?|pts|units?|weight|tips?)|rounding|round\s*adj|cash|change|baki|tender\w*|tunai|bayaran\s*tunai|balance|points?|qty)\b|小计|小計|找零|找赎/i;

// OCR often reads the decimal point as a comma ("RM 14,40"): a comma before exactly two final digits is a decimal
// point too. "1,250" (no decimals) is still not an amount, and "1,234.50" keeps its thousands comma.
const AMOUNT_RE = /(?<![\d.,%])-?\s*(?:RM|MYR)?\s*(\d{1,3}(?:,\d{3})+|\d+)[.,](\d{2})(?![\d%])/gi;

function amountsIn(text: string): Cents[] {
  const out: Cents[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const c = Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]);
    if (c > 0) out.push(c);
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number, today: string): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  const s = `${y}-${pad(m)}-${pad(d)}`;
  // Not in the future (1 day slack for time zones) and not older than 3 years.
  if (s > addDays(today, 1) || s < `${Number(today.slice(0, 4)) - 3}${today.slice(4)}`) return null;
  return s;
}

export function findDate(text: string, today: string): string | null {
  const tries: string[] = [];
  for (const m of text.matchAll(/\b(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})\b/g)) {
    const d = validDate(+m[1], +m[2], +m[3], today);
    if (d) tries.push(d);
  }
  for (const m of text.matchAll(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/g)) {
    // Malaysia: day first. Fall back to month first only when day-first is impossible.
    const d = validDate(+m[3], +m[2], +m[1], today) ?? validDate(+m[3], +m[1], +m[2], today);
    if (d) tries.push(d);
  }
  for (const m of text.matchAll(/\b(\d{1,2})[\s\-/.]?([A-Za-z]{3,9})\.?[\s\-/.,]*(\d{4}|\d{2})\b/g)) {
    const mo = monthNumber(m[2], true);
    const d = mo ? validDate(+m[3], mo, +m[1], today) : null;
    if (d) tries.push(d);
  }
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/g)) {
    const mo = monthNumber(m[1], true);
    const d = mo ? validDate(+m[3], mo, +m[2], today) : null;
    if (d) tries.push(d);
  }
  return tries[0] ?? null;
}

export function findTime(text: string): string | null {
  for (const m of text.matchAll(/\b(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([AaPp]\.?[Mm]\.?)?(?![\d.])/g)) {
    // "16.96" is money, not a time: only take "." when AM/PM follows.
    if (m[0].includes('.') && !m[3] && !m[0].includes(':')) continue;
    let h = Number(m[1]);
    const min = Number(m[2]);
    const ap = m[3]?.toLowerCase().replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h < 24 && min < 60) return `${pad(h)}:${pad(min)}`;
  }
  return null;
}

const NOT_SHOP =
  /\b(jalan|jln|lorong|taman|tmn|persiaran|lebuh|no\.?\s*\d|lot\s*\d|level|lantai|floor|block|blok|bandar|selangor|johor|penang|pulau pinang|perak|kedah|kelantan|melaka|sabah|sarawak|pahang|terengganu|negeri|wilayah|kuala lumpur|petaling jaya|shah alam|tel|phone|fax|hp|whatsapp|www\.|http|@|email|sst|gst|reg|roc|co\.?\s*no|company no|tax invoice|invoice|receipt|resit|official|simplified|welcome|selamat|thank|terima kasih|cashier|table|order|bill|date|time|tarikh|masa|member)\b|\d{5}\b|\(\d{4,}-[A-Z]\)|\d{6,}/i;

// Screen titles in e-wallet / app receipts that are not the shop.
const HEADING =
  /^(payment|payment details?|transaction history|payment successful|transaction details?|transaction receipt|details|activity|receipt|e-?receipt|successful|berjaya|transfer|transferred|paid|order (paid|details|summary|completed)|pembayaran|butiran transaksi)$/i;
// Labelled fields on e-wallet detail screens (TNG "Transfer To", "Receiver", "Merchant"…): the value is the shop / person.
const PAYEE_LABEL = /^(transfer to|transferred to|receiver|recipient|merchant|merchant name|paid to|pay to|payee|penerima|kepada)\s*:?$/i;
// Delivery apps: the shop is the restaurant on the "Order from …" line, not the app.
const DELIVERY_APP = /^(grab\s*food|foodpanda|shopee\s*food|air\s*asia\s*food|deliver\s*eat)$/i;
const ORDER_FROM = /\b(?:order(?:ed)?\s+from|restaurant|merchant)\s*[:\-]?\s+(.+)$/i;
const PAID_TO = /^(?:payment|paid|pay|transfer|pembayaran)\s+(?:to|kepada)\s+(.+)$/i;

const shopText = (s: string) => {
  const name = cleanShopName(s.replace(/\s+-\s+/g, ' '));
  return name ? prettyMerchant(name) : null;
};

/**
 * The value printed next to a label such as "Transfer To": with positions, the text to the right of the label on
 * its row (a long name can wrap onto two lines); without positions, the next line.
 */
function labelledValue(lines: OcrLine[], label: RegExp): string | null {
  const i = lines.findIndex((l) => label.test(l.text.trim()));
  if (i < 0) return null;
  const f = lines[i].frame;
  if (!f) {
    const next = lines[i + 1]?.text.trim();
    return next && !label.test(next) ? next : null;
  }
  const mid = (f.top + f.bottom) / 2;
  const h = Math.max(f.bottom - f.top, 1);
  const parts = lines
    .filter((l) => l.frame && l.frame.left > f.right && Math.abs((l.frame.top + l.frame.bottom) / 2 - mid) < h * 1.6)
    .sort((a, b) => a.frame!.top - b.frame!.top)
    .map((l) => l.text.trim());
  return parts.length ? parts.join(' ') : null;
}

export function findMerchant(input: string[] | OcrLine[]): string | null {
  const ocr: OcrLine[] = input.map((l) => (typeof l === 'string' ? { text: l } : l));
  const payee = labelledValue(ocr, PAYEE_LABEL);
  if (payee && (payee.match(/[A-Za-z一-鿿]/g) ?? []).length >= 2) return shopText(payee);
  const lines = ocr.map((l) => l.text);
  for (const raw of lines.slice(0, 8)) {
    const s = cleanShopName(raw.replace(/^[^A-Za-z0-9一-鿿]+/, '').replace(PAID_TO, '$1'));
    const letters = (s.match(/[A-Za-z一-鿿]/g) ?? []).length;
    if (letters < 3 || letters < s.length * 0.5) continue;
    if (HEADING.test(s) || NOT_SHOP.test(s)) continue;
    if (amountsIn(s).length) continue;
    if (DELIVERY_APP.test(s)) {
      const from = lines.map((l) => l.match(ORDER_FROM)?.[1]).find(Boolean);
      if (from) return shopText(from);
    }
    return shopText(s);
  }
  return null;
}

/** A line that is only an amount ("-RM12.50", "RM 12.50"): the big number on an e-wallet payment screen. */
const LONE_AMOUNT = /^[-+]?\s*(RM|MYR)\s*\d{1,3}(,\d{3})*([.,]\d{2})$|^[-+]?\s*\d{1,3}(,\d{3})*[.,]\d{2}\s*(RM|MYR)?$/i;
const PAID_OK = /\b(successful|success|berjaya|completed|paid|approved|transferred)\b/i;

type Frame = NonNullable<OcrLine['frame']>;
const midOf = (r: Frame) => (r.top + r.bottom) / 2;
const isLabel = (l: OcrLine) => (l.text.replace(/\b(rm|myr)\b/gi, '').match(/[A-Za-z一-鿿]/g) ?? []).length >= 3;

/**
 * The label an amount-only line belongs to: the nearest line with words to its left.
 * ML Kit often puts "TOTAL" and its amount in different blocks, and a photo or a scanned page can be a little
 * tilted, so the amount may sit lower or higher than its label by more than half a line. "RM" or "x2" isn't a label.
 */
function labelIndex(lines: OcrLine[], amt: OcrLine): number | null {
  if (!amt.frame) return null;
  const a = amt.frame;
  let best: number | null = null;
  let bestD = Infinity;
  lines.forEach((l, k) => {
    if (!l.frame || l === amt || !isLabel(l) || l.frame.left >= a.left) return;
    const d = Math.abs(midOf(l.frame) - midOf(a));
    if (d < bestD) {
      best = k;
      bestD = d;
    }
  });
  return best;
}

/** Amounts that sit on the same printed row as line `i` (using frames), or on that line / the next one. */
function rowAmounts(lines: OcrLine[], i: number): Cents[] {
  const own = amountsIn(lines[i].text);
  if (own.length) return own.slice(-1);
  const f = lines[i].frame;
  if (f) {
    const h = Math.max(f.bottom - f.top, 1);
    const same = lines
      .filter((l, j) => j !== i && l.frame && l.frame.left > f.left && Math.abs(midOf(l.frame) - midOf(f)) < h * 1.5 && amountsIn(l.text).length && labelIndex(lines, l) === i)
      .sort((a, b) => a.frame!.left - b.frame!.left);
    const last = same[same.length - 1];
    return last ? amountsIn(last.text).slice(-1) : [];
  }
  const next = lines[i + 1];
  return next && !SKIP.test(next.text) && !TOTAL_WORDS.some(([re]) => re.test(next.text)) ? amountsIn(next.text).slice(0, 1) : [];
}

export function findBill(input: OcrLine[] | string, today: string): BillGuess {
  const lines: OcrLine[] = (typeof input === 'string' ? input.split(/\r?\n/).map((text) => ({ text })) : input)
    .map((l) => ({ ...l, text: l.text.trim() }))
    .filter((l) => l.text);
  const all = lines.map((l) => l.text).join('\n');
  const notes: string[] = [];

  // Candidates from "TOTAL"-type lines.
  const cands: { amount: Cents; rank: number; at: number }[] = [];
  lines.forEach((l, i) => {
    // "Total After Rounding" contains "rounding", so it is checked before the SKIP words.
    if (!AFTER_ROUNDING.test(l.text) && SKIP.test(l.text)) return;
    const hit = TOTAL_WORDS.find(([re]) => re.test(l.text));
    if (!hit) return;
    for (const a of rowAmounts(lines, i)) cands.push({ amount: a, rank: hit[1], at: i });
  });

  const datedRows = lines.filter((l) => findDate(l.text, today)).length;
  const signed = lines.filter((l) => /(^|\s)[-+]\s*(RM\s*)?\d+\.\d{2}\b/i.test(l.text)).length;
  const looksLikeList = !cands.length && (datedRows >= 3 || signed >= 3);
  if (looksLikeList) notes.push('This looks like a transaction history. Tap "Scan with AI" to read every row.');

  let total: Cents | null = null;
  let clear = false;
  let conflict = false;
  // Not a Cash / Change / Balance amount. An amount in its own OCR block counts as part of its label's row.
  const notSkipped = (l: OcrLine) => {
    if (SKIP.test(l.text)) return false;
    const k = isLabel(l) ? null : labelIndex(lines, l);
    return k === null || !SKIP.test(lines[k].text);
  };
  const lone = looksLikeList ? [] : [...new Set(lines.filter((l) => LONE_AMOUNT.test(l.text) && notSkipped(l)).flatMap((l) => amountsIn(l.text)))];
  if (cands.length) {
    const best = Math.max(...cands.map((c) => c.rank));
    const top = cands.filter((c) => c.rank === best);
    total = top[top.length - 1].amount; // the last one printed wins
    // Two different "total" amounts (e.g. 16.96 before rounding, 16.95 after): pick the best one but don't be sure.
    conflict = new Set(cands.filter((c) => c.rank >= 2).map((c) => c.amount)).size > 1;
    clear = best >= 2 && !conflict;
    if (conflict) notes.push('Found more than one total. Check the amount.');
    else if (!clear) notes.push('Total not labelled clearly. Check the amount.');
  } else if (lone.length === 1) {
    // E-wallet payment screen (TNG, Grab, Boost…): one big "-RM12.50" and a "Successful" status.
    total = lone[0];
    clear = PAID_OK.test(all);
    if (!clear) notes.push("Couldn't find the word TOTAL. Check the amount.");
  } else if (!looksLikeList) {
    // No total line: the largest amount in the bottom half of the receipt.
    const lower = lines.slice(Math.floor(lines.length / 2)).filter(notSkipped);
    const amounts = lower.flatMap((l) => amountsIn(l.text));
    if (amounts.length) {
      total = Math.max(...amounts);
      notes.push("Couldn't find the word TOTAL. Check the amount.");
    } else notes.push("Couldn't find an amount.");
  }

  // Cash - change = total confirms a weakly labelled total; a mismatch means something was misread.
  const cashLine = lines.find((l) => /\b(cash|tunai)\b/i.test(l.text) && !/change|baki/i.test(l.text));
  const changeLine = lines.find((l) => /\b(change|baki)\b/i.test(l.text));
  if (total && cashLine && changeLine) {
    const cash = amountsIn(cashLine.text)[0];
    const change = amountsIn(changeLine.text)[0];
    if (cash && change !== undefined) {
      if (cash - change === total) clear = !conflict;
      else {
        clear = false;
        notes.push("Cash minus change doesn't match the total. Check the amount.");
      }
    }
  }

  const date = findDate(all, today);
  if (!date) notes.push('No date found, so today is used.');
  // Time: prefer the one printed with the date ("23/11/2026 14:15:30"); a screenshot's first line alone ("12:10")
  // is the phone's clock in the status bar, not the payment time.
  const noDates = (s: string) => s.replace(/\b\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}\b/g, ' ');
  const dateLine = lines.find((l) => findDate(l.text, today) && findTime(noDates(l.text)));
  const clock = /^\d{1,2}[:.]\d{2}\b/;
  const time = dateLine
    ? findTime(noDates(dateLine.text))
    : findTime(noDates(lines.filter((l, i) => !(i < 2 && clock.test(l.text) && l.text.replace(clock, '').replace(/[^A-Za-z0-9]/g, '').length < 4)).map((l) => l.text).join('\n')));
  const merchant = findMerchant(lines);

  return { merchant, date, time, total, confidence: clear && !!date && !looksLikeList ? 'high' : 'low', notes, looksLikeList };
}

/** The bill as an expense draft. `known` is true when merchant memory already has the shop. */
export function billDraft(b: BillGuess, today: string, memory: Map<string, string>): { draft: DraftTxn; known: boolean } {
  const merchant = b.merchant ?? 'Receipt';
  const key = merchantKey(merchant);
  const categoryId = key ? memory.get(key) ?? null : null;
  return {
    draft: { type: 'expense', amount: b.total ?? 0, date: b.date ?? today, time: b.time, merchant, merchantKey: key, categoryId, note: null, method: null },
    known: !!categoryId,
  };
}

/** "Add automatically when sure": high confidence and a shop the user has categorised before. */
export const sureEnough = (b: BillGuess, known: boolean) => b.confidence === 'high' && !!b.total && known;

/** Why a shared bill was not added automatically, in plain words for the Check bill card (null when it would be). */
export function notAutoAddedBecause(b: BillGuess, known: boolean): string | null {
  if (sureEnough(b, known)) return null;
  if (!b.total || b.confidence !== 'high') return 'Not added automatically: the amount or date needs a check.';
  return 'Not added automatically: first time at this shop. Pick a category and add it once; next time a bill from this shop is saved straight away.';
}

/** Reading order for ML Kit lines: top to bottom, then left to right, so a label and its amount end up near each other. */
export function sortOcrLines(lines: OcrLine[]): OcrLine[] {
  return [...lines].sort((a, b) => {
    const am = a.frame ? (a.frame.top + a.frame.bottom) / 2 : 0;
    const bm = b.frame ? (b.frame.top + b.frame.bottom) / 2 : 0;
    const h = a.frame ? a.frame.bottom - a.frame.top : 1;
    return Math.abs(am - bm) < h * 0.5 ? (a.frame?.left ?? 0) - (b.frame?.left ?? 0) : am - bm;
  });
}
