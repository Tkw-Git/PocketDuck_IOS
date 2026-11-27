// Advanced import: the user copies PROMPT into any chat AI (Claude, ChatGPT, Gemini), attaches statements or
// another app's export, and pastes the JSON reply back. This file turns that reply into ImportRows (the same rows
// the CSV importer makes), plus trips and account balances. Pure code, unit-tested.
import { cleanShopName, prettyMerchant } from './merchant';
import { addDays, today } from './dates';
import { detectProvider } from './banks';
import { categoryPath, type ImportProblem, type ImportRow } from './importer';
import type { AccountType } from '../db/repo';
import type { Cents } from './money';

export const PROMPT = `Read every transaction AND every account balance in the attached file(s) and reply with JSON. The files may be bank or credit card statements, e-wallet history (Touch 'n Go, GrabPay, Boost, ShopeePay), loan or investment statements, or an export / spreadsheet from another money app (CSV, Excel, Google Sheets, PDF, screenshots).

=== TRANSACTIONS ===
One entry per transaction row:
- date: YYYY-MM-DD
- time: HH:MM (24-hour) if shown, else null
- type: "expense", "income" or "transfer" (money moved between two of the user's own accounts, e.g. bank to e-wallet top-up, credit card payment from a bank account). If the source app labels a row as a transfer, keep it a transfer.
- description: clean merchant / payee name (drop reference numbers, codes and trailing digits), or null if the file has no merchant name (many money-tracker apps only store a category).
- amount: NEGATIVE for money out / debits, POSITIVE for money in / credits. For a transfer, use the amount as a positive number.
- currency: 3-letter ISO code from the symbol, column or header. Use "MYR" if not stated (RM = MYR).
- category: the category label the file already uses, kept exactly ("Food & Drinks", "Transport > Petrol"). If the file has no categories, a short plain-English one only when the merchant makes it obvious ("groceries", "petrol", "salary"). Otherwise "?". Never invent one.
- account: the account name as printed ("Maybank Savings", "Touch 'n Go eWallet", "CIMB Visa"), or "Unknown".
- to_account: for transfers only, the destination account name; otherwise null.
- note: any memo / remark column text, or null.
- trip: trip name ONLY if the file explicitly names a trip, or there is an unmistakable cluster of flights + hotel + overseas spending in one short period. Local Grab rides, petrol and online shopping in foreign currency are NOT trips. If unsure: null.

Skip ONLY: running-balance lines, opening / closing balance lines, statement totals, headers, footers and disclosures.

Summary grids (rows = categories, columns = months) are real data: emit one transaction per filled month cell, dated the last day of that month, with the row label as category and description. Income rows positive, cost rows negative. Skip budget / target columns, Total / Net rows and columns, blank, "-", 0 and error cells. Never double count: only use a grid category if it is not already itemised in a transaction list.

=== TRIPS (optional) ===
For each trip used above: name (same text as the transaction's trip), startDate, endDate (YYYY-MM-DD).

=== ACCOUNTS ===
One entry per distinct account / card / loan / holding:
- name: as printed (same text used in the transactions' account field)
- type: one of "cash", "bank", "ewallet", "credit" (credit card, pay later), "loan" (mortgage, personal, car, PTPTN), "investment" (brokerage, unit trust, crypto), "asset" (EPF, ASB, property, fixed deposit, other illiquid)
- balance: latest balance as a POSITIVE number (for credit cards and loans: the amount owed)
- currency: 3-letter code, "MYR" if not stated
- as_of: YYYY-MM-DD of that balance, or the statement end date
- note: anything useful (account number last 4 digits, ticker and units), or null

=== REPLY FORMAT ===
Reply with ONLY one JSON code block, no other text:

\`\`\`json
{
  "source": "<bank / app name, or 'Multiple'>",
  "period": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" },
  "trips": [ { "name": "Tokyo 2026", "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD" } ],
  "transactions": [
    { "date": "YYYY-MM-DD", "time": null, "type": "expense", "description": "...", "amount": -0.00, "currency": "MYR", "category": "...", "account": "...", "to_account": null, "note": null, "trip": null }
  ],
  "accounts": [
    { "name": "...", "type": "bank", "balance": 0.00, "currency": "MYR", "as_of": "YYYY-MM-DD", "note": null }
  ]
}
\`\`\`

Rules:
- Never make anything up. Only output what is in the files.
- Never skip, shorten or summarise rows. Read every page of every file and output every row.
- Multiple files: process each fully, then merge into the same arrays.
- If a statement only shows day and month, take the year from the statement period (watch for December to January).
- Do not ask questions, do not refuse, do not offer to split the answer.
- If your reply gets cut off, stop mid-JSON. I will say "continue" and you carry on exactly where you stopped.`;

export interface AiTrip {
  name: string;
  start: string;
  end: string;
}

export interface AiBalance {
  name: string;
  type: AccountType;
  /** Ledger sign: liabilities (credit, loan) are negative. */
  balance: Cents;
  asOf: string;
  note: string | null;
}

export interface ParsedAiImport {
  source: string | null;
  rows: ImportRow[];
  trips: AiTrip[];
  balances: AiBalance[];
  problems: ImportProblem[];
  /** Transactions or balances not in RM. PocketDuck is RM-only, so these are left out (counted here). */
  foreign: { count: number; currencies: string[] };
}

/** Pulls the JSON object out of an AI reply: a ```json block, or the text from the first "{" to the last "}". */
export function extractJson(reply: string): unknown {
  const s = reply.replace(/^﻿/, '').trim();
  if (!s) throw new Error('The clipboard is empty. Copy the whole JSON reply from the AI first.');
  const blocks = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim()).filter((b) => b.startsWith('{'));
  const candidates = blocks.length ? blocks : [];
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) candidates.push(s.slice(a, b + 1));
  let lastErr: Error | null = null;
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch (e) {
      lastErr = e as Error;
    }
  }
  if (a < 0) throw new Error("That doesn't look like the AI's JSON reply. Copy the whole code block and try again.");
  throw new Error(
    `The JSON is incomplete or broken (${lastErr?.message ?? 'parse error'}). If the AI stopped part-way, reply "continue" there, then copy the full answer.`,
  );
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const ymd = (v: unknown): string | null => {
  const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCDate() === +m[3] && d.getUTCMonth() === +m[2] - 1 ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const hhmm = (v: unknown): string | null => {
  const m = str(v).match(/^(\d{1,2}):(\d{2})/);
  return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
};
/** Number or numeric string ("1,234.50", "RM 12") to cents. */
const cents = (v: unknown): Cents | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  const s = str(v).replace(/rm|myr/gi, '').replace(/[,\s]/g, '');
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
};
const currencyOf = (v: unknown): string => {
  const c = str(v).toUpperCase();
  return !c || c === 'RM' ? 'MYR' : c;
};
const unknownName = (s: string) => !s || /^(unknown|n\/?a|null|none|-|\?)$/i.test(s);

/** Account type from the AI's label (PocketDuck's own names, or the wider names other apps use). */
export function accountTypeOf(label: unknown, name = ''): AccountType {
  const t = str(label).toLowerCase();
  // "debit card" is a bank account, not money owed.
  if (/debit|atm card/.test(t)) return 'bank';
  if (/credit|card|pay ?later|bnpl|atome|spaylater/.test(t)) return 'credit';
  if (/loan|mortgage|ptptn|financing|hire purchase/.test(t)) return 'loan';
  if (/illiquid|asset|property|epf|kwsp|asb|fixed deposit|retire/.test(t)) return 'asset';
  if (/invest|stock|crypto|unit trust|brokerage|commodity/.test(t)) return 'investment';
  if (/e-?wallet/.test(t)) return 'ewallet';
  if (t === 'bank' || /saving|current|checking/.test(t)) return 'bank';
  const n = name.toLowerCase();
  if (/touch ?'?n ?go|tng|grabpay|boost|shopee ?pay|bigpay|mae\b|setel/.test(n)) return 'ewallet';
  // Some apps call every account "Cash": keep it cash unless the name is clearly a bank account.
  if (t === 'cash') return detectProvider(name)?.kind === 'bank' || /\b(bank|saving|current|account)/.test(n) ? 'bank' : 'cash';
  if (/^(cash|wallet|duit|petty)/.test(n)) return 'cash';
  return 'bank';
}

/**
 * Validates the AI reply. Bad rows become problems (line = position in the transactions list, from 1);
 * the rest become ImportRows ready for planImport.
 */
export function parseAiImport(data: unknown, opts: { today?: string } = {}): ParsedAiImport {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The reply is not a JSON object with "transactions".');
  const o = data as Record<string, unknown>;
  const list = Array.isArray(o.transactions) ? o.transactions : [];
  const accs = Array.isArray(o.accounts) ? o.accounts : [];
  if (!list.length && !accs.length) throw new Error('No transactions or accounts found in the reply.');
  const maxDate = opts.today ? addDays(opts.today, 1) : null;
  const rows: ImportRow[] = [];
  const problems: ImportProblem[] = [];
  const foreign = new Set<string>();
  let foreignCount = 0;

  list.forEach((raw, i) => {
    const line = i + 1;
    if (!raw || typeof raw !== 'object') return problems.push({ line, message: 'Not a transaction.' });
    const t = raw as Record<string, unknown>;
    const date = ymd(t.date);
    if (!date) return problems.push({ line, message: `Date not understood ("${str(t.date)}").` });
    if (maxDate && date > maxDate) return problems.push({ line, message: `Date is in the future (${date}).` });
    const cur = currencyOf(t.currency);
    if (cur !== 'MYR') {
      foreign.add(cur);
      foreignCount++;
      return;
    }
    const signed = cents(t.amount);
    if (!signed) return problems.push({ line, message: signed === 0 ? 'Amount is 0.' : `Amount "${str(t.amount)}" not understood.` });
    const amount = Math.abs(signed);
    if (amount > 100_000_000_00) return problems.push({ line, message: 'Amount too large.' });
    const typeLabel = str(t.type).toLowerCase();
    const account = str(t.account);
    const toAccount = str(t.to_account ?? t.toAccount);
    let type: ImportRow['type'];
    if (typeLabel.startsWith('transfer')) {
      if (unknownName(toAccount)) return problems.push({ line, message: 'Transfer without a "to account".' });
      type = 'transfer';
    } else if (typeLabel === 'expense' || typeLabel === 'income') type = typeLabel;
    else type = signed < 0 ? 'expense' : 'income';
    const cat = str(t.category);
    const desc = str(t.description ?? t.merchant ?? t.payee);
    const trip = str(t.trip);
    rows.push({
      line,
      type,
      amount,
      date,
      time: hhmm(t.time),
      merchant: unknownName(desc) ? '' : prettyMerchant(cleanShopName(desc)),
      note: str(t.note) || null,
      category: type === 'transfer' || unknownName(cat) ? null : categoryPath(cat),
      account: unknownName(account) ? null : account,
      toAccount: type === 'transfer' ? toAccount : null,
      trip: unknownName(trip) ? null : trip,
    });
  });

  const trips: AiTrip[] = [];
  for (const raw of Array.isArray(o.trips) ? o.trips : []) {
    const t = (raw ?? {}) as Record<string, unknown>;
    const name = str(t.name);
    const start = ymd(t.startDate ?? t.start_date ?? t.start);
    const end = ymd(t.endDate ?? t.end_date ?? t.end);
    if (name && start && end && end >= start && !trips.some((x) => x.name.toLowerCase() === name.toLowerCase())) trips.push({ name, start, end });
  }
  // A trip named on transactions but missing from "trips": span its own transactions.
  const inferred = new Set<AiTrip>();
  for (const r of rows) {
    if (!r.trip) continue;
    const t = trips.find((x) => x.name.toLowerCase() === r.trip!.toLowerCase());
    if (!t) {
      const n = { name: r.trip, start: r.date, end: r.date };
      trips.push(n);
      inferred.add(n);
    } else if (inferred.has(t)) {
      if (r.date < t.start) t.start = r.date;
      if (r.date > t.end) t.end = r.date;
    }
  }

  const balances: AiBalance[] = [];
  const period = (o.period ?? o.statement) as Record<string, unknown> | undefined;
  const periodEnd = ymd(period?.end ?? (period?.period as Record<string, unknown> | undefined)?.end);
  for (const raw of accs) {
    const a = (raw ?? {}) as Record<string, unknown>;
    const name = str(a.name);
    if (unknownName(name)) continue;
    if (currencyOf(a.currency) !== 'MYR') {
      foreign.add(currencyOf(a.currency));
      foreignCount++;
      continue;
    }
    const value = cents(a.balance);
    if (value === null) continue;
    const type = accountTypeOf(a.type, name);
    const asOf = ymd(a.as_of ?? a.asOf) ?? periodEnd ?? opts.today ?? today();
    const owed = type === 'credit' || type === 'loan';
    balances.push({ name, type, balance: owed ? -Math.abs(value) : value, asOf, note: str(a.note ?? a.notes) || null });
  }

  return {
    source: str(o.source ?? (o.statement as Record<string, unknown> | undefined)?.issuer) || null,
    rows,
    trips,
    balances,
    problems,
    foreign: { count: foreignCount, currencies: [...foreign].sort() },
  };
}
