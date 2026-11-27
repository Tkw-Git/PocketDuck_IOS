// Import transactions from a CSV or Excel sheet: parse, guess columns, turn rows into transactions,
// and match category / account names. Pure code, unit-tested. The screen and the database writes
// live in app/import.tsx and services/importer.ts.
import { cleanShopName, merchantKey, prettyMerchant } from './merchant';
import { monthNumber } from './months';
import { addDays } from './dates';
import { findDuplicate, type ExistingTxn } from './ocr';
import type { Cents } from './money';

/** A cell from CSV (always text) or Excel (text, number, date). */
export type Cell = string | number | boolean | Date | null | undefined;

// ---------- CSV ----------

function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  let best = ',';
  let bestCount = -1;
  for (const d of [',', ';', '\t', '|']) {
    let n = 0;
    let q = false;
    for (const ch of firstLine) {
      if (ch === '"') q = !q;
      else if (!q && ch === d) n++;
    }
    if (n > bestCount) {
      best = d;
      bestCount = n;
    }
  }
  return best;
}

/** RFC 4180-style CSV: quoted cells, "" escapes, newlines inside quotes, CRLF, BOM. `,` `;` tab or `|`. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const d = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === d) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// ---------- columns ----------

export type ImportField = 'date' | 'time' | 'amount' | 'out' | 'in' | 'type' | 'category' | 'account' | 'toAccount' | 'merchant' | 'note';
export type Mapping = Record<ImportField, number | null>;

export const FIELD_LABEL: Record<ImportField, string> = {
  date: 'Date',
  time: 'Time',
  amount: 'Amount',
  out: 'Money out',
  in: 'Money in',
  type: 'Type',
  category: 'Category',
  account: 'Account',
  toAccount: 'To account',
  merchant: 'Shop / description',
  note: 'Note',
};

// Header words per field, most specific first. Matched on the lower-cased header without punctuation.
const SYNONYMS: [ImportField, string[]][] = [
  ['toAccount', ['to account', 'to wallet', 'transfer to', 'destination']],
  ['out', ['money out', 'debit', 'withdrawal', 'withdrawals', 'expense amount', 'spent', 'outflow', 'paid out', 'dr']],
  ['in', ['money in', 'credit', 'deposit', 'deposits', 'income amount', 'inflow', 'received', 'cr']],
  ['date', ['date', 'transaction date', 'trans date', 'posting date', 'posted date', 'tarikh', 'day', 'datetime', 'date time']],
  ['time', ['time', 'masa']],
  ['amount', ['amount', 'amount rm', 'amount myr', 'value', 'jumlah', 'total', 'sum', 'price', 'cost']],
  ['type', ['type', 'transaction type', 'income expense', 'kind', 'direction', 'in out', 'jenis']],
  ['category', ['category', 'categories', 'sub category', 'subcategory', 'kategori', 'group']],
  ['account', ['account', 'wallet', 'from account', 'payment method', 'paid with', 'source account', 'akaun', 'bank']],
  ['merchant', ['merchant', 'payee', 'description', 'shop', 'store', 'name', 'title', 'details', 'item', 'vendor', 'keterangan', 'transaction description']],
  ['note', ['note', 'notes', 'memo', 'remark', 'remarks', 'comment', 'comments', 'catatan']],
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Best guess of which column is which. Each column is used at most once. */
export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = { date: null, time: null, amount: null, out: null, in: null, type: null, category: null, account: null, toAccount: null, merchant: null, note: null };
  const used = new Set<number>();
  const h = headers.map((x) => norm(String(x ?? '')));
  // Exact matches first, then "header contains the word".
  for (const pass of ['exact', 'contains'] as const) {
    for (const [field, words] of SYNONYMS) {
      if (m[field] !== null) continue;
      for (const w of words) {
        const i = h.findIndex((x, idx) => !used.has(idx) && (pass === 'exact' ? x === w : w.length > 2 && (` ${x} `).includes(` ${w} `)));
        if (i >= 0) {
          m[field] = i;
          used.add(i);
          break;
        }
      }
    }
  }
  // "Date" and "Time" in one column ("Date/Time") is fine: time is taken from the date cell.
  if (m.amount !== null && (m.out !== null || m.in !== null)) {
    // A sheet with Debit/Credit columns usually also has a Balance-like "amount"; prefer the split columns.
    if (m.out !== null && m.in !== null) m.amount = null;
  }
  return m;
}

// ---------- values ----------

export type DateFormat = 'auto' | 'dmy' | 'mdy' | 'ymd';

const pad = (n: number) => String(n).padStart(2, '0');
const validYmd = (y: number, m: number, d: number) => {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // 31 Feb
  return `${y}-${pad(m)}-${pad(d)}`;
};

/** Picks D/M vs M/D from the numbers seen in the column (Malaysia: day first unless proven otherwise). */
export function detectDateFormat(values: Cell[]): Exclude<DateFormat, 'auto'> {
  let firstBig = false;
  let secondBig = false;
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = v.trim().match(/^(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})/);
    if (!m) continue;
    if (m[1].length === 4) return 'ymd';
    if (Number(m[1]) > 12) firstBig = true;
    if (Number(m[2]) > 12) secondBig = true;
  }
  return secondBig && !firstBig ? 'mdy' : 'dmy';
}

/** True when no date in the column proves day-first or month-first (e.g. only 03/04/2026 and 05/06/2026). */
export function datesAmbiguous(values: Cell[]): boolean {
  let unclear = false;
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = v.trim().match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a > 12 || b > 12) return false;
    if (a !== b) unclear = true;
  }
  return unclear;
}

const timeOf = (s: string): string | null => {
  const m = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase().replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h < 24 ? `${pad(h)}:${m[2]}` : null;
};

/** Date (and time, when the cell has one) from a CSV string, an Excel date number or an Excel Date. */
export function parseDateCell(v: Cell, fmt: Exclude<DateFormat, 'auto'>): { date: string; time: string | null } | null {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    // Excel stores times as a day fraction; 13:45 can come back as 13:44:59.999. Round to the minute.
    v = new Date(Math.round(v.getTime() / 60000) * 60000);
    const date = `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
    const hasTime = v.getUTCHours() || v.getUTCMinutes();
    return { date, time: hasTime ? `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : null };
  }
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v).trim())) {
    // Excel serial date: days since 1899-12-30.
    const n = Number(v);
    if (n < 20000 || n > 80000) return null;
    return parseDateCell(new Date(Math.round((n - 25569) * 86400000)), fmt);
  }
  const s = String(v).trim();
  const time = timeOf(s.replace(/^\S+/, '')) ?? (/T\d/.test(s) ? timeOf(s.split('T')[1]) : null);
  let m = s.match(/^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})/);
  if (m) {
    const d = validYmd(+m[1], +m[2], +m[3]);
    return d ? { date: d, time } : null;
  }
  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
  if (m) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    const d = fmt === 'mdy' ? validYmd(y, a, b) : validYmd(y, b, a);
    return d ? { date: d, time } : null;
  }
  // 12 Nov 2026, 12-Nov-26, 12 November 2026
  m = s.match(/^(\d{1,2})[\s\-/.]*([A-Za-z]{3,9})\.?[\s\-/.,]*(\d{2,4})/);
  if (m && monthNumber(m[2])) {
    const d = validYmd(+m[3], monthNumber(m[2])!, +m[1]);
    return d ? { date: d, time } : null;
  }
  // Nov 12, 2026
  m = s.match(/^([A-Za-z]{3,9})[\s.]+(\d{1,2}),?\s+(\d{4})/);
  if (m && monthNumber(m[1])) {
    const d = validYmd(+m[3], monthNumber(m[1])!, +m[2]);
    return d ? { date: d, time } : null;
  }
  return null;
}

/** "dot" = 1,234.50 (Malaysia, UK, US). "comma" = 1.234,50 (much of Europe, Indonesia). */
export type NumberFormat = 'dot' | 'comma';

/** Strips sign, brackets, DR/CR and currency. Returns the bare number text and whether it is negative. */
function splitSign(v: string): { s: string; neg: boolean } {
  let s = v.trim();
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (/\bdr\.?$/i.test(s)) neg = true;
  // "RM1,250.50", "RM 12", "MYR12.00", "-RM12.50": the currency may touch the number.
  s = s.replace(/\b(dr|cr)\.?$/i, '').replace(/rm|myr|usd|sgd/gi, '').replace(/\s/g, '');
  if (s.endsWith('-')) {
    neg = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  } else if (s.startsWith('+')) s = s.slice(1);
  return { s, neg };
}

const DOT_NUM = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;
const COMMA_NUM = /^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
const numberIn = (s: string, fmt: NumberFormat): number | null => {
  if (!(fmt === 'dot' ? DOT_NUM : COMMA_NUM).test(s)) return null;
  return Number(fmt === 'dot' ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.'));
};

/**
 * Signed amount in cents: "RM 1,250.50", "RM1,250.50", "-12.50", "(12.50)", "12.50-", "12.50 DR" (minus), "12.50 CR" (plus).
 * With `fmt = 'comma'`: "1.250,50", "-12,50". A cell that doesn't fit the format ("12,50" as dot) gives null, never a guess.
 */
export function parseAmountCell(v: Cell, fmt: NumberFormat = 'dot'): Cents | null {
  if (v === null || v === undefined || typeof v === 'boolean' || v instanceof Date) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (!v.trim()) return null;
  const { s, neg } = splitSign(v);
  const n = numberIn(s, fmt);
  if (n === null) return null;
  const c = Math.round(n * 100);
  return neg ? -c : c;
}

/**
 * Which number format the amount columns use. "12.50" proves dot and "12,50" proves comma.
 * "1,250" and "1.250" mean different things in each format, so they only count as unclear.
 */
export function detectNumberFormat(values: Cell[]): { format: NumberFormat; ambiguous: boolean } {
  let dot = 0;
  let comma = 0;
  let unclear = 0;
  for (const v of values) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const { s } = splitSign(v);
    const a = numberIn(s, 'dot');
    const b = numberIn(s, 'comma');
    if (a !== null && b === null) dot++;
    else if (b !== null && a === null) comma++;
    else if (a !== null && b !== null && a !== b) unclear++;
  }
  if (comma > dot) return { format: 'comma', ambiguous: dot > 0 };
  return { format: 'dot', ambiguous: comma > 0 || (dot === 0 && unclear > 0) };
}

export function parseTypeCell(v: Cell): 'expense' | 'income' | 'transfer' | null {
  const s = norm(String(v ?? ''));
  if (!s) return null;
  if (/^(transfer|transfers|xfer|tf|pindahan)/.test(s)) return 'transfer';
  if (/^(expense|expenses|spend|spending|out|outflow|debit|dr|withdrawal|payment|purchase|perbelanjaan|keluar)$/.test(s)) return 'expense';
  if (/^(income|in|inflow|credit|cr|deposit|salary|refund|pendapatan|masuk)$/.test(s)) return 'income';
  return null;
}

// ---------- rows -> transactions ----------

export interface ImportOptions {
  dateFormat: DateFormat;
  /** When there is no Type column and a single Amount column: negative = expense (true) or every row is an expense (false). */
  negativeIsExpense: boolean;
  /** 'auto' (default) looks at the amount columns. */
  numberFormat?: NumberFormat | 'auto';
  /** Rows dated after today + 1 day are refused (the bill finder's future-date rule). */
  today?: string;
}

export interface ImportRow {
  line: number; // 1-based line in the file, header = line 1
  type: 'expense' | 'income' | 'transfer';
  amount: Cents; // always > 0
  date: string;
  time: string | null;
  merchant: string;
  note: string | null;
  /** ["Transport", "Petrol"] for "Transport > Petrol"; ["Petrol"] for "Petrol". */
  category: string[] | null;
  account: string | null;
  toAccount: string | null;
  /** Trip name (advanced import only). */
  trip?: string | null;
}

export interface ImportProblem {
  line: number;
  message: string;
}

const text = (v: Cell): string => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v)).trim();

export function categoryPath(v: Cell): string[] | null {
  const s = text(v);
  if (!s) return null;
  // " / " is part of real names ("Grab / e-hailing"), so only ">" and ":" split levels.
  const parts = s.split(/\s*[>:]\s*/).map((x) => x.trim()).filter(Boolean);
  return parts.length ? parts.slice(-2) : null;
}

/** `rows` excludes the header row. */
export interface BuiltImport {
  rows: ImportRow[];
  problems: ImportProblem[];
  /** Things read one way that could mean another. Shown in the preview; the rows are still imported. */
  warnings: string[];
  numberFormat: NumberFormat;
  dateFormat: Exclude<DateFormat, 'auto'>;
}

export function buildImport(rows: Cell[][], map: Mapping, opts: ImportOptions): BuiltImport {
  const out: ImportRow[] = [];
  const problems: ImportProblem[] = [];
  const warnings: string[] = [];
  const empty = (message: string): BuiltImport => ({ rows: [], problems: [{ line: 1, message }], warnings, numberFormat: 'dot', dateFormat: 'dmy' });
  if (map.date === null) return empty('Choose which column is the date.');
  if (map.amount === null && map.out === null && map.in === null) return empty('Choose the amount column (or Money out / Money in).');
  const get = (r: Cell[], f: ImportField) => (map[f] === null ? undefined : r[map[f]!]);
  const dateCells = rows.map((r) => r[map.date!]);
  const fmt = opts.dateFormat === 'auto' ? detectDateFormat(dateCells) : opts.dateFormat;
  if (opts.dateFormat === 'auto' && fmt === 'dmy' && datesAmbiguous(dateCells)) {
    warnings.push('Dates like "03/04/2026" could be day/month or month/day. They are read as day/month (3 Apr 2026). If that is wrong, set Date format to M/D/Y.');
  }
  let numFmt: NumberFormat;
  if (!opts.numberFormat || opts.numberFormat === 'auto') {
    const det = detectNumberFormat(rows.flatMap((r) => [get(r, 'amount'), get(r, 'out'), get(r, 'in')]));
    numFmt = det.format;
    if (det.ambiguous) {
      warnings.push(
        numFmt === 'dot'
          ? "Some amounts may use a decimal comma (like \"12,50\"). Amounts are read as 1,234.50, and rows that don't fit are listed as problems. If your file uses 1.234,50, change Number format."
          : "Most amounts use a decimal comma, so they are read as 1.234,50, and rows that don't fit are listed as problems. If that is wrong, change Number format.",
      );
    }
  } else numFmt = opts.numberFormat;
  const maxDate = opts.today ? addDays(opts.today, 1) : null;

  rows.forEach((r, i) => {
    const line = i + 2;
    const d = parseDateCell(get(r, 'date'), fmt);
    if (!d) return problems.push({ line, message: `Date not understood ("${text(get(r, 'date'))}").` });
    if (maxDate && d.date > maxDate) return problems.push({ line, message: `Date is in the future (${d.date}).` });

    let type: ImportRow['type'] | null = parseTypeCell(get(r, 'type'));
    let amount: Cents | null = null;
    const outC = parseAmountCell(get(r, 'out'), numFmt);
    const inC = parseAmountCell(get(r, 'in'), numFmt);
    const amt = parseAmountCell(get(r, 'amount'), numFmt);
    if (outC) {
      amount = Math.abs(outC);
      type = type ?? 'expense';
    } else if (inC) {
      amount = Math.abs(inC);
      type = type ?? 'income';
    } else if (amt !== null) {
      amount = Math.abs(amt);
      // "Minus = expense": the sign decides. "All are expenses": every row is an expense, whatever its sign.
      if (!type) type = !opts.negativeIsExpense || amt < 0 ? 'expense' : 'income';
    }
    if (map.type !== null && text(get(r, 'type')) && !parseTypeCell(get(r, 'type'))) {
      return problems.push({ line, message: `Type "${text(get(r, 'type'))}" not understood (use expense, income or transfer).` });
    }
    if (!amount) {
      const raw = [get(r, 'amount'), get(r, 'out'), get(r, 'in')].map(text).find((x) => x && parseAmountCell(x, numFmt) === null);
      return problems.push({ line, message: raw ? `Amount "${raw}" not understood as ${numFmt === 'dot' ? '1,234.50' : '1.234,50'}.` : 'No amount.' });
    }
    if (amount > 100_000_000_00) return problems.push({ line, message: 'Amount too large.' });
    const toAccount = text(get(r, 'toAccount')) || null;
    if (type === 'transfer' && !toAccount) return problems.push({ line, message: 'Transfer without a "To account".' });

    const timeCell = text(get(r, 'time'));
    out.push({
      line,
      type: type!,
      amount,
      date: d.date,
      time: (timeCell ? timeOf(timeCell) : null) ?? d.time,
      merchant: prettyMerchant(cleanShopName(text(get(r, 'merchant')))),
      note: text(get(r, 'note')) || null,
      category: type === 'transfer' ? null : categoryPath(get(r, 'category')),
      account: text(get(r, 'account')) || null,
      toAccount: type === 'transfer' ? toAccount : null,
    });
  });
  return { rows: out, problems, warnings, numberFormat: numFmt, dateFormat: fmt };
}

// ---------- names -> ids ----------

export interface CatRef {
  id: string;
  name: string;
  parent_id: string | null;
  kind: 'expense' | 'income';
}
export interface AccRef {
  id: string;
  name: string;
}

/** A saved transaction, for the duplicate check. Transfers also need their type and both accounts. */
export type ImportExisting = ExistingTxn & { type?: 'expense' | 'income' | 'transfer' | 'lend' | 'settle' | 'adjust'; accountId?: string; toAccountId?: string | null };

/** A reference to an existing row (`id`) or to one the import will create (`key`). */
export type Ref = { id: string } | { key: string };

export interface PlannedTxn {
  line: number;
  type: ImportRow['type'];
  amount: Cents;
  date: string;
  time: string | null;
  merchant: string;
  note: string | null;
  account: Ref;
  toAccount: Ref | null;
  category: Ref | null;
  trip?: string | null;
}

export interface ImportPlan {
  txns: PlannedTxn[];
  newAccounts: { key: string; name: string }[];
  newCategories: { key: string; name: string; kind: 'expense' | 'income'; parent: Ref | null }[];
  duplicates: number;
  problems: ImportProblem[];
}

export function planImport(
  rows: ImportRow[],
  lookups: { categories: CatRef[]; accounts: AccRef[]; existing: ImportExisting[] },
  opts: { defaultAccountId: string | null; createMissing: boolean; skipDuplicates: boolean },
): ImportPlan {
  const lc = (s: string) => s.trim().toLowerCase();
  const plan: ImportPlan = { txns: [], newAccounts: [], newCategories: [], duplicates: 0, problems: [] };
  const accByName = new Map(lookups.accounts.map((a) => [lc(a.name), { id: a.id } as Ref]));
  const newCat = new Map<string, Ref>();
  const byDate = new Map<string, ImportExisting[]>();
  for (const x of lookups.existing) byDate.set(x.date, [...(byDate.get(x.date) ?? []), x]);

  const account = (name: string | null): Ref | null => {
    if (!name) return opts.defaultAccountId ? { id: opts.defaultAccountId } : null;
    const hit = accByName.get(lc(name));
    if (hit) return hit;
    if (!opts.createMissing) return opts.defaultAccountId ? { id: opts.defaultAccountId } : null;
    const ref = { key: `acc:${lc(name)}` };
    plan.newAccounts.push({ key: ref.key, name: name.trim() });
    accByName.set(lc(name), ref);
    return ref;
  };

  const findCat = (name: string, kind: 'expense' | 'income', parentId: string | null | undefined) => {
    const same = lookups.categories.filter((c) => lc(c.name) === lc(name) && (parentId === undefined || c.parent_id === parentId));
    return same.find((c) => c.kind === kind) ?? null;
  };
  const category = (path: string[] | null, kind: 'expense' | 'income'): Ref | null => {
    if (!path) return null;
    const [first, second] = path;
    if (path.length === 1) {
      const hit = findCat(first, kind, undefined);
      if (hit) return { id: hit.id };
    } else {
      const parent = findCat(first, kind, null);
      const child = parent ? findCat(second, kind, parent.id) : null;
      if (child) return { id: child.id };
      if (!opts.createMissing) return parent ? { id: parent.id } : null;
    }
    if (!opts.createMissing) return null;
    const key = `cat:${kind}:${path.map(lc).join('>')}`;
    const cached = newCat.get(key);
    if (cached) return cached;
    let parent: Ref | null = null;
    if (path.length === 2) {
      const p = findCat(first, kind, null);
      parent = p ? { id: p.id } : category([first], kind);
      // A parent found by name that is itself a sub-category can't take children (2 levels only).
      if (p === null && parent && 'id' in parent) {
        const pc = lookups.categories.find((c) => c.id === (parent as { id: string }).id);
        if (pc?.parent_id) parent = { id: pc.parent_id };
      }
    }
    const ref = { key };
    plan.newCategories.push({ key, name: (path.length === 2 ? second : first).trim(), kind, parent });
    newCat.set(key, ref);
    return ref;
  };

  for (const r of rows) {
    const acc = account(r.account);
    if (!acc) {
      plan.problems.push({ line: r.line, message: 'No account: choose a default account.' });
      continue;
    }
    // A transfer's destination is never guessed: it must match (or be created by name).
    const to = r.type === 'transfer' && r.toAccount ? accByName.get(lc(r.toAccount)) ?? (opts.createMissing ? account(r.toAccount) : null) : null;
    if (r.type === 'transfer' && !to) {
      plan.problems.push({ line: r.line, message: `To account "${r.toAccount}" not found.` });
      continue;
    }
    if (to && JSON.stringify(to) === JSON.stringify(acc)) {
      plan.problems.push({ line: r.line, message: 'Transfer from and to the same account.' });
      continue;
    }
    if (opts.skipDuplicates && r.type === 'transfer') {
      // Same amount, day and both accounts (and time, when both have one) = already imported.
      const from = 'id' in acc ? acc.id : null;
      const toId = to && 'id' in to ? to.id : null;
      const dup =
        from &&
        toId &&
        (byDate.get(r.date) ?? []).some(
          (x) => x.type === 'transfer' && x.amount === r.amount && x.accountId === from && x.toAccountId === toId && !(r.time && x.time && r.time !== x.time),
        );
      if (dup) {
        plan.duplicates++;
        continue;
      }
    } else if (opts.skipDuplicates) {
      const dup = findDuplicate(
        { type: r.type as 'expense' | 'income', amount: r.amount, date: r.date, time: r.time, merchant: r.merchant, merchantKey: merchantKey(r.merchant), categoryId: null, note: null, method: null },
        (byDate.get(r.date) ?? []).filter((x) => x.type !== 'transfer'),
      );
      if (dup) {
        plan.duplicates++;
        continue;
      }
    }
    plan.txns.push({
      line: r.line,
      type: r.type,
      amount: r.amount,
      date: r.date,
      time: r.time,
      merchant: r.merchant,
      note: r.note,
      account: acc,
      toAccount: to,
      category: r.type === 'transfer' ? null : category(r.category, r.type),
      trip: r.trip ?? null,
    });
  }
  return plan;
}
