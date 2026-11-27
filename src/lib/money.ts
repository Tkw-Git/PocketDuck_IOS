// Money is stored as integer cents (sen) to avoid floating-point drift.

export type Cents = number;

export function toCents(value: number | string | null | undefined): Cents {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.\-]/g, ''));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromCents(c: Cents): number {
  return c / 100;
}

/** "RM 1,234.50" / "-RM 12.00". */
export function formatMoney(c: Cents, currency = 'MYR', opts: { sign?: boolean; compact?: boolean } = {}): string {
  const neg = c < 0;
  const abs = Math.abs(c) / 100;
  let body: string;
  if (opts.compact && abs >= 10000) {
    body = abs >= 1_000_000 ? `${(abs / 1_000_000).toFixed(2)}M` : `${(abs / 1000).toFixed(1)}k`;
  } else {
    body = abs.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  const sym = currency === 'MYR' ? 'RM' : currency;
  const prefix = neg ? '-' : opts.sign && c > 0 ? '+' : '';
  return `${prefix}${sym} ${body}`;
}

export function formatPct(ratio: number, digits = 2): string {
  if (!Number.isFinite(ratio)) return '–';
  const sign = ratio > 0 ? '+' : '';
  return `${sign}${(ratio * 100).toFixed(digits)}%`;
}

/** Full-width digits and punctuation (CJK keyboards) to ASCII; odd spaces to plain spaces. */
function asciiNumbers(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.')
    .replace(/，/g, ',')
    .replace(/[    ]/g, ' ');
}

/**
 * Turn one number token into a plain "1234.50" string, deciding what a comma means:
 * - "1,234" / "1,234.50" / "1 234.50": comma or space between groups of 3 is a thousands separator.
 * - "12,50" / "12,5" (no dot, 1–2 digits after the only comma): the comma is the decimal point.
 * Anything else ("1,23,4", "12,345,6") is ambiguous and gives null. More than 2 decimals gives null.
 */
function plainNumber(token: string): string | null {
  const t = token.trim();
  if (/^\d{1,3}([ ,]\d{3})+(\.\d{1,2})?$/.test(t)) return t.replace(/[ ,]/g, '');
  if (/^\d+,\d{1,2}$/.test(t)) return t.replace(',', '.');
  if (/^\d*\.?\d{0,2}$/.test(t) && t !== '' && t !== '.') return t;
  return null;
}

// A thousands-grouped number first (so "1,234.50" is not cut at the comma), then a plain one.
const NUMBER_TOKEN = /\d{1,3}(?:[ ,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/;

/**
 * Parse keypad, pasted or OCR text such as "12.5", "RM12.50", "1,200", "12,50", "Total: RM 12.50".
 * When the text has RM/MYR, the number after it wins; otherwise the first number. A leading minus is ignored.
 * Returns null when there is no positive amount with at most 2 decimals.
 */
export function parseAmount(input: string): Cents | null {
  const s = asciiNumbers(input);
  const afterCurrency = s.match(new RegExp(`(?:RM|MYR)\\s*[-+]?\\s*(${NUMBER_TOKEN.source})`, 'i'));
  const token = afterCurrency ? afterCurrency[1] : s.match(NUMBER_TOKEN)?.[0];
  if (!token) return null;
  const plain = plainNumber(token);
  if (plain === null) return null;
  const c = toCents(plain);
  return c > 0 ? c : null;
}

/**
 * Strict form validation for money fields (opening balance, amount owed, value, limit).
 * Blank means 0 when `required` is false. Text, negative numbers and more than 2 decimals are rejected
 * with a message the screen can show as-is. Commas follow the same rules as parseAmount.
 */
export function validateAmount(input: string, label: string, opts: { required?: boolean } = {}): { cents: Cents } | { error: string } {
  const cleaned = asciiNumbers(input).replace(/rm|myr/gi, '').trim();
  if (cleaned === '') return opts.required ? { error: `Enter the ${label.toLowerCase()}.` } : { cents: 0 };
  if (cleaned.startsWith('-')) return { error: `${label} can't be negative. Enter the amount without a minus sign.` };
  const plain = plainNumber(cleaned);
  if (plain === null) return { error: `${label} must be a number, like 1250.50.` };
  return { cents: toCents(plain) };
}

/** Optional percentage 0–100 (interest rates). Blank gives null. */
export function validateRate(input: string): { rate: number | null } | { error: string } {
  const s = input.replace('%', '').trim();
  if (!s) return { rate: null };
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { error: 'Interest rate must be a number between 0 and 100, like 3.5.' };
  return { rate: n || null };
}
