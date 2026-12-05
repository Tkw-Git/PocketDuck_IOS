// Data access. All money values are integer cents.
import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { merchantKey } from '../lib/merchant';
import { nestingError } from '../lib/categories';
import type { DraftTxn } from '../lib/ocr';
import type { TradeKind } from '../lib/networth';
import { balanceSql, nativeBalanceSql, seedDefaultCategories } from './schema';
import { canHoldCurrency, isForeign, minorToRm, normCode, rmToMinor } from '../lib/currency';
import { AUTO_COLOR, detectProvider } from '../lib/banks';
import { notifyDataChanged } from '../lib/dataEvents';

export const uid = () => randomUUID();
const now = () => new Date().toISOString();

// ---------- types ----------
export type AccountType = 'cash' | 'bank' | 'ewallet' | 'credit' | 'loan' | 'investment' | 'asset';
export const LIABILITY_TYPES: AccountType[] = ['credit', 'loan'];

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  asset_class: string | null;
  currency: string;
  opening_balance: number;
  icon: string;
  color: string;
  credit_limit: number | null;
  credit_statement_day: number | null;
  credit_due_day: number | null;
  interest_rate: number | null;
  maturity_date: string | null;
  include_in_networth: number;
  sort_order: number;
  archived: number;
  /** Detected or chosen bank / e-wallet key (lib/banks.ts). */
  provider?: string | null;
  /** Custom icon picked from the gallery. */
  logo_uri?: string | null;
}

export interface Category {
  id: string;
  name: string;
  parent_id: string | null;
  kind: 'expense' | 'income';
  icon: string;
  color: string;
  sort_order: number;
}

/**
 * lend = money out to people (a split I paid), settle = money back from people.
 * adjust = a balance correction (amount is signed: + adds, − removes). None of these are spending or income.
 */
export type TxnType = 'expense' | 'income' | 'transfer' | 'lend' | 'settle' | 'adjust';

export interface Txn {
  id: string;
  type: TxnType;
  amount: number;
  currency: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  date: string;
  time: string | null;
  merchant: string;
  merchant_key: string;
  note: string | null;
  source: string;
  receipt_id: string | null;
  /** v2: set when the bill is part of a split. */
  split_id?: string | null;
  /** v2 trips: the trip, and the original foreign amount (minor units) + RM rate. `amount` stays RM. */
  trip_id?: string | null;
  orig_amount?: number | null;
  orig_currency?: string | null;
  fx_rate?: number | null;
  /** Schema 7: a transfer into an account in another currency — what arrived, in to_currency minor units. */
  to_amount?: number | null;
  to_currency?: string | null;
  /** v2.1: created by a repeating record. */
  recurring_id?: string | null;
}

export interface Holding {
  id: string;
  account_id: string;
  asset_class: 'stock' | 'crypto' | 'gold';
  symbol: string;
  name: string | null;
  exchange: string | null;
  quote_currency: string;
}

export interface Trade {
  id: string;
  holding_id: string;
  kind: TradeKind;
  qty: number;
  price: number;
  fee: number;
  fx_rate: number;
  trade_date: string;
  transfer_txn_id: string | null;
  created_at: string;
}

/** Shape positionFromTrades needs. created_at orders trades entered on the same day. */
export const toTradeInput = (t: Trade) => ({ kind: t.kind, qty: t.qty, price: t.price, fee: t.fee, fxRate: t.fx_rate, tradeDate: t.trade_date, createdAt: t.created_at });

export interface PriceRow {
  symbol: string;
  price: number;
  currency: string;
  price_myr: number;
  change_pct: number | null;
  as_of: string;
}

export interface Suggestion {
  id: string;
  batch_id: string;
  source: string;
  payload: SuggestionPayload;
  status: 'pending' | 'saved' | 'dismissed';
  duplicate_of: string | null;
  image_uri: string | null;
  created_at: string;
}
export interface SuggestionPayload extends DraftTxn {
  accountId?: string | null;
  receiptId?: string | null;
  warning?: string | null;
  /** v2: caught from a bank / e-wallet notification. */
  notif?: { package: string; label: string; postedAt: number; kind: 'expense' | 'income' | 'reload' };
  /** v2: money moved between two of your accounts (paired bank debit + wallet reload). Saved as a transfer. */
  transfer?: { from: string; to: string };
}

// ---------- saved AI reads ----------
export async function getAiCache(db: SQLiteDatabase, key: string): Promise<{ provider: string; reply: string } | null> {
  return (await db.getFirstAsync<{ provider: string; reply: string }>('SELECT provider, reply FROM ai_cache WHERE key = ?', [key])) ?? null;
}
export async function putAiCache(db: SQLiteDatabase, key: string, provider: string, reply: string) {
  await db.runAsync('INSERT OR REPLACE INTO ai_cache (key, provider, reply, created_at) VALUES (?, ?, ?, ?)', [key, provider, reply, new Date().toISOString()]);
  await db.runAsync('DELETE FROM ai_cache WHERE key NOT IN (SELECT key FROM ai_cache ORDER BY created_at DESC LIMIT 300)');
}
export async function dropAiCache(db: SQLiteDatabase, key: string) {
  await db.runAsync('DELETE FROM ai_cache WHERE key = ?', [key]);
}

// ---------- settings ----------
export async function getSetting(db: SQLiteDatabase, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  return r?.value ?? null;
}
export async function setSetting(db: SQLiteDatabase, key: string, value: string | null) {
  if (value === null) await db.runAsync('DELETE FROM settings WHERE key = ?', [key]);
  else await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
}

// ---------- accounts ----------
export function listAccounts(db: SQLiteDatabase, includeArchived = false) {
  return db.getAllAsync<Account>(
    `SELECT * FROM accounts WHERE deleted_at IS NULL ${includeArchived ? '' : 'AND archived = 0'} ORDER BY sort_order, created_at`,
  );
}
export function getAccount(db: SQLiteDatabase, id: string) {
  return db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
}
export async function saveAccount(db: SQLiteDatabase, a: Partial<Account> & { name: string; type: AccountType }): Promise<string> {
  const t = now();
  const id = a.id ?? uid();
  await db.runAsync(
    `INSERT INTO accounts (id,name,type,asset_class,currency,opening_balance,icon,color,credit_limit,credit_statement_day,credit_due_day,
       interest_rate,maturity_date,include_in_networth,sort_order,archived,provider,logo_uri,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name,type=excluded.type,asset_class=excluded.asset_class,currency=excluded.currency,
       opening_balance=excluded.opening_balance,icon=excluded.icon,color=excluded.color,credit_limit=excluded.credit_limit,
       credit_statement_day=excluded.credit_statement_day,credit_due_day=excluded.credit_due_day,interest_rate=excluded.interest_rate,
       maturity_date=excluded.maturity_date,include_in_networth=excluded.include_in_networth,archived=excluded.archived,
       provider=excluded.provider,logo_uri=excluded.logo_uri,updated_at=excluded.updated_at`,
    [
      id, a.name, a.type, a.asset_class ?? null, canHoldCurrency(a.type) ? normCode(a.currency) : 'MYR', a.opening_balance ?? 0, a.icon ?? iconFor(a.type),
      a.color ?? AUTO_COLOR, a.credit_limit ?? null, a.credit_statement_day ?? null, a.credit_due_day ?? null,
      a.interest_rate ?? null, a.maturity_date ?? null, a.include_in_networth ?? 1, a.sort_order ?? 99, a.archived ?? 0,
      a.provider !== undefined ? a.provider : detectProvider(a.name)?.key ?? null, a.logo_uri ?? null, t, t,
    ],
  );
  return id;
}
export async function deleteAccount(db: SQLiteDatabase, id: string) {
  const t = now();
  await db.runAsync('UPDATE accounts SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}
export function iconFor(type: AccountType): string {
  return (
    { cash: 'cash', bank: 'business', ewallet: 'phone-portrait', credit: 'card', loan: 'document-text', investment: 'trending-up', asset: 'diamond' } as const
  )[type];
}

/**
 * Ledger balance per account (opening + flows), in the account's own currency: RM sen, or minor units of a foreign
 * account's currency (CNY fen, JPY yen). For investment accounts this is the uninvested cash.
 */
export async function accountBalances(db: SQLiteDatabase, asOf?: string): Promise<Map<string, number>> {
  const params = asOf ? [asOf, asOf] : [];
  const rows = await db.getAllAsync<{ id: string; bal: number }>(balanceSql(!!asOf), params);
  const out = new Map(rows.map((r) => [r.id, r.bal]));
  const foreign = await db.getAllAsync<{ id: string; currency: string; opening_balance: number }>(
    "SELECT id, currency, opening_balance FROM accounts WHERE deleted_at IS NULL AND currency <> 'MYR'",
  );
  if (!foreign.length) return out;
  const flows = new Map((await db.getAllAsync<{ id: string; nat: number; rm: number }>(nativeBalanceSql(!!asOf), params)).map((r) => [r.id, r]));
  const fx = await cachedFx(db);
  for (const a of foreign) {
    const f = flows.get(a.id);
    const rate = fx.get(normCode(a.currency))?.rate_myr;
    // RM-only rows (written before the rate was known) count at today's rate; none when there is no rate yet.
    const fromRm = f?.rm && rate ? rmToMinor(f.rm, a.currency, rate) : 0;
    out.set(a.id, a.opening_balance + (f?.nat ?? 0) + fromRm);
  }
  return out;
}

// ---------- categories ----------
export function listCategories(db: SQLiteDatabase) {
  return db.getAllAsync<Category>('SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY kind DESC, sort_order, name');
}
export async function saveCategory(db: SQLiteDatabase, c: Partial<Category> & { name: string; kind: 'expense' | 'income' }) {
  if (c.parent_id) {
    const err = nestingError(await listCategories(db), c.id, c.parent_id);
    if (err) throw new Error(err);
  }
  const t = now();
  const id = c.id ?? uid();
  await db.runAsync(
    `INSERT INTO categories (id,name,parent_id,kind,icon,color,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent_id=excluded.parent_id,kind=excluded.kind,icon=excluded.icon,
       color=excluded.color,updated_at=excluded.updated_at`,
    [id, c.name, c.parent_id ?? null, c.kind, c.icon ?? 'pricetag', c.color ?? '#8A94A6', c.sort_order ?? 999, t, t],
  );
  return id;
}
export async function deleteCategory(db: SQLiteDatabase, id: string) {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
    await db.runAsync('UPDATE categories SET parent_id = NULL, updated_at = ? WHERE parent_id = ?', [t, id]);
    await db.runAsync('UPDATE transactions SET category_id = NULL, updated_at = ? WHERE category_id = ?', [t, id]);
    await db.runAsync('DELETE FROM merchant_memory WHERE category_id = ?', [id]);
    await db.runAsync('UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE category_id = ?', [t, t, id]);
  });
}

// ---------- transactions ----------
export interface TxnFilter {
  month?: string;
  from?: string;
  to?: string;
  search?: string;
  categoryId?: string;
  accountId?: string;
  type?: TxnType;
  limit?: number;
}
export function listTransactions(db: SQLiteDatabase, f: TxnFilter = {}) {
  const where = ['t.deleted_at IS NULL'];
  const p: (string | number)[] = [];
  const add = (cond: string, ...params: (string | number)[]) => {
    where.push(cond);
    p.push(...params);
  };
  if (f.month) add('substr(t.date,1,7) = ?', f.month);
  if (f.from) add('t.date >= ?', f.from);
  if (f.to) add('t.date <= ?', f.to);
  if (f.type) add('t.type = ?', f.type);
  if (f.accountId) add('(t.account_id = ? OR t.to_account_id = ?)', f.accountId, f.accountId);
  if (f.categoryId) add('(t.category_id = ? OR t.category_id IN (SELECT id FROM categories WHERE parent_id = ?))', f.categoryId, f.categoryId);
  if (f.search) {
    // Merchant, note, amount, category (and its parent, so "Transport" finds Petrol), account names.
    where.push(`(t.merchant LIKE ? OR t.note LIKE ? OR CAST(t.amount/100.0 AS TEXT) LIKE ?
      OR t.category_id IN (SELECT c.id FROM categories c LEFT JOIN categories pc ON pc.id = c.parent_id WHERE c.name LIKE ? OR pc.name LIKE ?)
      OR t.account_id IN (SELECT id FROM accounts WHERE name LIKE ?)
      OR t.to_account_id IN (SELECT id FROM accounts WHERE name LIKE ?))`);
    const q = `%${f.search.trim()}%`;
    p.push(q, q, q, q, q, q, q);
  }
  return db.getAllAsync<Txn>(
    `SELECT t.* FROM transactions t WHERE ${where.join(' AND ')} ORDER BY t.date DESC, COALESCE(t.time,'') DESC, t.created_at DESC
     ${f.limit ? `LIMIT ${Math.floor(f.limit)}` : ''}`,
    p,
  );
}
export function getTransaction(db: SQLiteDatabase, id: string) {
  return db.getFirstAsync<Txn>('SELECT * FROM transactions WHERE id = ?', [id]);
}
export async function saveTransaction(db: SQLiteDatabase, x: Omit<Txn, 'id' | 'merchant_key' | 'currency' | 'source' | 'receipt_id'> & Partial<Txn>) {
  const t = now();
  const id = x.id ?? uid();
  const key = merchantKey(x.merchant);
  await db.runAsync(
    `INSERT INTO transactions (id,type,amount,currency,account_id,to_account_id,category_id,date,time,merchant,merchant_key,note,source,receipt_id,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET type=excluded.type,amount=excluded.amount,account_id=excluded.account_id,to_account_id=excluded.to_account_id,
       category_id=excluded.category_id,date=excluded.date,time=excluded.time,merchant=excluded.merchant,merchant_key=excluded.merchant_key,
       note=excluded.note,updated_at=excluded.updated_at`,
    [
      id, x.type, Math.abs(Math.round(x.amount)), x.currency ?? 'MYR', x.account_id, x.type === 'transfer' ? x.to_account_id : null,
      x.type === 'transfer' ? null : x.category_id, x.date, x.time ?? null, x.merchant ?? '', key, x.note ?? null,
      x.source ?? 'manual', x.receipt_id ?? null, t, t,
    ],
  );
  if (x.type !== 'transfer' && x.category_id && key) await learnMerchant(db, key, x.category_id);
  await fillForeignSides(db, id);
  return id;
}
/**
 * Currencies (schema 7): which currency the paying account moved in, its own amount, and for transfers what arrived.
 * Written by the record screen after saveTransaction; `amount` (RM) is already saved.
 */
export async function setTxnCurrency(
  db: SQLiteDatabase,
  id: string,
  x: { currency: string; orig_amount: number | null; orig_currency: string | null; fx_rate: number | null; to_amount: number | null; to_currency: string | null },
) {
  await db.runAsync(
    'UPDATE transactions SET currency = ?, orig_amount = ?, orig_currency = ?, fx_rate = ?, to_amount = ?, to_currency = ?, updated_at = ? WHERE id = ?',
    [normCode(x.currency), x.orig_amount, x.orig_currency, x.fx_rate, x.to_amount, x.to_currency, now(), id],
  );
}

/**
 * A record saved by a currency-unaware path (repeats, scans, splits, notifications) on an account held in another
 * currency: add the account's own amount at the cached rate, so CNY 10 stays CNY 10 later.
 */
async function fillForeignSides(db: SQLiteDatabase, id: string) {
  const r = await db.getFirstAsync<{
    type: TxnType; amount: number; orig_amount: number | null; orig_currency: string | null; to_amount: number | null; to_currency: string | null; cur: string | null; to_cur: string | null;
  }>(
    `SELECT t.type, t.amount, t.orig_amount, t.orig_currency, t.to_amount, t.to_currency, a.currency AS cur, b.currency AS to_cur
       FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN accounts b ON b.id = t.to_account_id WHERE t.id = ?`,
    [id],
  );
  if (!r) return;
  const from = normCode(r.cur);
  const to = r.type === 'transfer' && r.to_cur ? normCode(r.to_cur) : null;
  if (!isForeign(from) && !(to && isForeign(to))) return;
  const fx = await cachedFx(db);
  let { orig_amount, orig_currency } = r;
  let fx_rate: number | null = null;
  const fromRate = fx.get(from)?.rate_myr;
  if (isForeign(from) && (orig_currency !== from || orig_amount == null) && fromRate) {
    orig_amount = rmToMinor(r.amount, from, fromRate);
    orig_currency = from;
    fx_rate = fromRate;
  }
  let { to_amount, to_currency } = r;
  const toRate = to ? fx.get(to)?.rate_myr : undefined;
  if (to && isForeign(to) && !(to_currency === to && to_amount != null) && !(orig_currency === to && orig_amount != null) && toRate) {
    to_amount = rmToMinor(r.amount, to, toRate);
    to_currency = to;
  }
  if (orig_amount === r.orig_amount && orig_currency === r.orig_currency && to_amount === r.to_amount && to_currency === r.to_currency) return;
  await db.runAsync(
    'UPDATE transactions SET currency = ?, orig_amount = ?, orig_currency = ?, fx_rate = COALESCE(?, fx_rate), to_amount = ?, to_currency = ? WHERE id = ?',
    [from, orig_amount, orig_currency, fx_rate, to_amount, to_currency, id],
  );
}

/** v2: trip tag and original currency (set after saveTransaction, which keeps its v1 columns). */
export async function setTxnTrip(db: SQLiteDatabase, id: string, x: { trip_id: string | null; orig_amount: number | null; orig_currency: string | null; fx_rate: number | null }) {
  await db.runAsync('UPDATE transactions SET trip_id = ?, orig_amount = ?, orig_currency = ?, fx_rate = ?, updated_at = ? WHERE id = ?', [
    x.trip_id, x.orig_amount, x.orig_currency, x.fx_rate, now(), id,
  ]);
}
export async function deleteTransaction(db: SQLiteDatabase, id: string) {
  const t = now();
  await db.runAsync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

/**
 * Balance correction: a signed 'adjust' row (not spending or income) so the account's balance becomes the new value today.
 * saveTransaction stores amounts unsigned, so this writes its own row. Returns null when nothing changes.
 */
export async function addAdjustment(db: SQLiteDatabase, accountId: string, delta: number, date: string): Promise<string | null> {
  const change = Math.round(delta);
  if (!change) return null;
  const t = now();
  const id = uid();
  // `delta` is in the account's own currency. A foreign account keeps it in orig_amount and an RM value at the
  // cached rate in `amount` (0 when there is no rate yet; the balance only reads orig_amount).
  const acc = await db.getFirstAsync<{ currency: string }>('SELECT currency FROM accounts WHERE id = ?', [accountId]);
  const code = normCode(acc?.currency);
  const rate = isForeign(code) ? (await cachedFx(db)).get(code)?.rate_myr ?? null : null;
  const amount = isForeign(code) ? (rate ? minorToRm(change, code, rate) : 0) : change;
  await db.runAsync(
    `INSERT INTO transactions (id,type,amount,currency,account_id,to_account_id,category_id,date,time,merchant,merchant_key,note,source,receipt_id,
       orig_amount,orig_currency,fx_rate,created_at,updated_at)
     VALUES (?,'adjust',?,?,?,NULL,NULL,?,NULL,'Balance adjustment','',NULL,'manual',NULL,?,?,?,?,?)`,
    [id, amount, code, accountId, date, isForeign(code) ? change : null, isForeign(code) ? code : null, rate, t, t],
  );
  return id;
}

/** Daily ledger balance for one account over the last `days` days (oldest first), for the card sparkline. */
export async function accountSeries(db: SQLiteDatabase, accountId: string, days = 30, end: string = new Date().toISOString().slice(0, 10)): Promise<number[]> {
  const acc = await getAccount(db, accountId);
  if (!acc) return [];
  if (acc.type === 'asset') {
    const rows = await balanceEntries(db, accountId);
    return rows.slice(0, days).reverse().map((r) => r.value);
  }
  const foreign = isForeign(acc.currency);
  const start = new Date(new Date(end + 'T00:00:00Z').getTime() - (days - 1) * 86400000).toISOString().slice(0, 10);
  // Net movement per day, walked back from today's balance. A foreign account walks its own currency.
  const flows = foreign
    ? await db.getAllAsync<{ date: string; d: number }>(
        `SELECT date, SUM(CASE WHEN type IN ('income','settle','adjust') THEN orig_amount WHEN type IN ('expense','transfer','lend') THEN -orig_amount ELSE 0 END) AS d
           FROM transactions WHERE account_id = ? AND orig_currency = ? AND orig_amount IS NOT NULL AND deleted_at IS NULL AND date > ? GROUP BY date
         UNION ALL
         SELECT date, SUM(CASE WHEN to_amount IS NOT NULL THEN to_amount ELSE orig_amount END) AS d FROM transactions
          WHERE to_account_id = ? AND type='transfer' AND deleted_at IS NULL AND date > ?
            AND ((to_amount IS NOT NULL AND to_currency = ?) OR (to_amount IS NULL AND orig_currency = ? AND orig_amount IS NOT NULL)) GROUP BY date`,
        [accountId, acc.currency, start, accountId, start, acc.currency, acc.currency],
      )
    : await db.getAllAsync<{ date: string; d: number }>(
        `SELECT date, SUM(CASE WHEN type IN ('income','settle') THEN amount WHEN type IN ('expense','transfer','lend') THEN -amount WHEN type='adjust' THEN amount ELSE 0 END) AS d
           FROM transactions WHERE account_id = ? AND deleted_at IS NULL AND date > ? GROUP BY date
         UNION ALL
         SELECT date, SUM(amount) AS d FROM transactions WHERE to_account_id = ? AND type='transfer' AND deleted_at IS NULL AND date > ? GROUP BY date`,
        [accountId, start, accountId, start],
      );
  const byDay = new Map<string, number>();
  for (const f of flows) byDay.set(f.date, (byDay.get(f.date) ?? 0) + f.d);
  const cur = foreign
    ? { bal: (await accountBalances(db)).get(accountId) }
    : (await db.getAllAsync<{ bal: number }>(`SELECT bal FROM (${balanceSql(false)}) WHERE id = ?`, [accountId]))[0];
  let bal = cur?.bal ?? acc.opening_balance;
  // Future-dated rows are in the current balance but not in "today".
  for (const [d, v] of byDay) if (d > end) bal -= v;
  const out: number[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(new Date(end + 'T00:00:00Z').getTime() - i * 86400000).toISOString().slice(0, 10);
    out.push(bal);
    bal -= byDay.get(d) ?? 0;
  }
  return out.reverse();
}

/** Bulk edit: set the same category, account or date on many transactions in one go. */
export async function bulkUpdateTransactions(db: SQLiteDatabase, ids: string[], patch: { category_id?: string; account_id?: string; date?: string }) {
  const cols = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!ids.length || !cols.length) return;
  const t = now();
  const set = [...cols.map(([k]) => `${k} = ?`), 'updated_at = ?'].join(', ');
  await db.withTransactionAsync(async () => {
    for (const id of ids) await db.runAsync(`UPDATE transactions SET ${set} WHERE id = ? AND deleted_at IS NULL`, [...cols.map(([, v]) => v as string), t, id]);
  });
}

/** Soft-delete many transactions (they can be restored with restoreTransactions). */
export async function deleteTransactions(db: SQLiteDatabase, ids: string[]) {
  const t = now();
  await db.withTransactionAsync(async () => {
    for (const id of ids) await db.runAsync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
  });
}

/** Undo for deleteTransactions. */
export async function restoreTransactions(db: SQLiteDatabase, ids: string[]) {
  const t = now();
  await db.withTransactionAsync(async () => {
    for (const id of ids) await db.runAsync('UPDATE transactions SET deleted_at = NULL, updated_at = ? WHERE id = ?', [t, id]);
  });
}

/** Income and expense between two dates, inclusive ("YYYY-MM-DD"). */
export async function periodTotals(db: SQLiteDatabase, from: string, to: string) {
  const r = await db.getFirstAsync<{ income: number | null; expense: number | null }>(
    `SELECT SUM(CASE WHEN type='income' THEN amount END) AS income, SUM(CASE WHEN type='expense' THEN amount END) AS expense
     FROM transactions WHERE deleted_at IS NULL AND date BETWEEN ? AND ?`,
    [from, to],
  );
  return { income: r?.income ?? 0, expense: r?.expense ?? 0 };
}
export function monthTotals(db: SQLiteDatabase, month: string) {
  return periodTotals(db, `${month}-01`, `${month}-31`);
}

/** Spend per top-level category between two dates, inclusive (children roll up into their parent). */
export function categorySpendBetween(db: SQLiteDatabase, from: string, to: string, kind: 'expense' | 'income' = 'expense') {
  return db.getAllAsync<{ category_id: string | null; total: number }>(
    `SELECT COALESCE(c.parent_id, t.category_id) AS category_id, SUM(t.amount) AS total
     FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.deleted_at IS NULL AND t.type = ? AND t.date BETWEEN ? AND ?
     GROUP BY COALESCE(c.parent_id, t.category_id) ORDER BY total DESC`,
    [kind, from, to],
  );
}
export function categorySpend(db: SQLiteDatabase, month: string, kind: 'expense' | 'income' = 'expense') {
  return categorySpendBetween(db, `${month}-01`, `${month}-31`, kind);
}

export function dailyTotals(db: SQLiteDatabase, month: string) {
  return db.getAllAsync<{ date: string; income: number; expense: number }>(
    `SELECT date, COALESCE(SUM(CASE WHEN type='income' THEN amount END),0) AS income,
            COALESCE(SUM(CASE WHEN type='expense' THEN amount END),0) AS expense
     FROM transactions WHERE deleted_at IS NULL AND substr(date,1,7) = ? GROUP BY date`,
    [month],
  );
}

// ---------- merchant memory ----------
export async function learnMerchant(db: SQLiteDatabase, key: string, categoryId: string) {
  await db.runAsync(
    `INSERT INTO merchant_memory (merchant_key, category_id, hits, updated_at) VALUES (?,?,1,?)
     ON CONFLICT(merchant_key) DO UPDATE SET
       hits = CASE WHEN category_id = excluded.category_id THEN hits + 1 ELSE 1 END,
       category_id = excluded.category_id, updated_at = excluded.updated_at`,
    [key, categoryId, now()],
  );
}
export async function merchantMemory(db: SQLiteDatabase): Promise<Map<string, string>> {
  const rows = await db.getAllAsync<{ merchant_key: string; category_id: string }>('SELECT merchant_key, category_id FROM merchant_memory');
  return new Map(rows.map((r) => [r.merchant_key, r.category_id]));
}
/** Past merchants starting with `prefix`, most used first. `type` limits them to that kind of record (shops, payers). */
export function recentMerchants(db: SQLiteDatabase, prefix: string, limit = 5, type?: TxnType) {
  return db.getAllAsync<{ merchant: string; category_id: string | null; n: number }>(
    `SELECT merchant, category_id, COUNT(*) AS n FROM transactions
     WHERE deleted_at IS NULL AND merchant <> '' AND merchant LIKE ? ESCAPE '\\' AND (? IS NULL OR type = ?)
     GROUP BY merchant_key ORDER BY n DESC, MAX(date) DESC LIMIT ?`,
    // % and _ typed by the user are plain characters, not wildcards.
    [`${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, type ?? null, type ?? null, limit],
  );
}

// ---------- budgets ----------
export function listBudgets(db: SQLiteDatabase) {
  return db.getAllAsync<{ category_id: string; amount: number }>('SELECT category_id, amount FROM budgets WHERE deleted_at IS NULL');
}
export async function setBudget(db: SQLiteDatabase, categoryId: string, amount: number | null) {
  const t = now();
  if (!amount) {
    await db.runAsync('UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE category_id = ?', [t, t, categoryId]);
    return;
  }
  await db.runAsync(
    `INSERT INTO budgets (category_id, amount, created_at, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(category_id) DO UPDATE SET amount=excluded.amount, updated_at=excluded.updated_at, deleted_at=NULL`,
    [categoryId, amount, t, t],
  );
}

// ---------- receipts & review queue ----------
export async function saveReceipt(
  db: SQLiteDatabase,
  r: { imageUri: string | null; raw: unknown; merchant: string | null; subtotal: number | null; service: number | null; tax: number | null; discount: number | null; total: number | null; items: { name: string; qty: number; amount: number }[] },
) {
  const t = now();
  const id = uid();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO receipts (id,image_uri,raw_json,merchant,subtotal,service_charge,tax,discount,total,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, r.imageUri, JSON.stringify(r.raw), r.merchant, r.subtotal, r.service, r.tax, r.discount, r.total, t, t],
    );
    let i = 0;
    for (const it of r.items) {
      await db.runAsync(
        `INSERT INTO receipt_items (id,receipt_id,name,qty,amount,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`,
        [uid(), id, it.name, it.qty, it.amount, i++, t, t],
      );
    }
  });
  return id;
}
export function receiptItems(db: SQLiteDatabase, receiptId: string) {
  return db.getAllAsync<{ id: string; name: string; qty: number; amount: number }>(
    'SELECT id, name, qty, amount FROM receipt_items WHERE receipt_id = ? AND deleted_at IS NULL ORDER BY sort_order',
    [receiptId],
  );
}
export function getReceipt(db: SQLiteDatabase, id: string) {
  return db.getFirstAsync<{ id: string; image_uri: string | null; subtotal: number | null; service_charge: number | null; tax: number | null; discount: number | null; total: number | null }>(
    'SELECT * FROM receipts WHERE id = ?',
    [id],
  );
}

/**
 * Receipt history: every kept scan image (receipt or e-wallet screenshot) with the saved records taken from it,
 * newest first. One row per image; a screenshot list can hold several records.
 */
export function listReceiptPhotos(db: SQLiteDatabase) {
  // An AI read saves the model's extract (it has "kind"); a free phone read saves only { ocr }.
  // SQLite takes the bare columns (merchant, amount, ...) from the row holding MAX(t.date).
  return db.getAllAsync<{
    receipt_id: string; txn_id: string; image_uri: string; merchant: string; amount: number; currency: string; date: string; type: TxnType;
    ai: number; screenshot: number; items: number; txns: number;
  }>(
    `SELECT r.id AS receipt_id, t.id AS txn_id, r.image_uri, t.merchant, t.amount, t.currency, MAX(t.date) AS date, t.type,
            CASE WHEN r.raw_json LIKE '%"kind"%' THEN 1 ELSE 0 END AS ai,
            CASE WHEN r.raw_json LIKE '%"screenshot"%' THEN 1 ELSE 0 END AS screenshot,
            (SELECT COUNT(*) FROM receipt_items i WHERE i.receipt_id = r.id AND i.deleted_at IS NULL) AS items,
            COUNT(t.id) AS txns
       FROM transactions t JOIN receipts r ON r.id = t.receipt_id
      WHERE t.deleted_at IS NULL AND r.image_uri IS NOT NULL AND r.image_uri <> ''
      GROUP BY r.id
      ORDER BY date DESC, MAX(r.created_at) DESC`,
  );
}

/** Forget a kept scan image (the records, items and totals stay). Returns the old file to delete. */
export async function clearReceiptPhoto(db: SQLiteDatabase, receiptId: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ image_uri: string | null }>('SELECT image_uri FROM receipts WHERE id = ?', [receiptId]);
  if (!row) return null;
  await db.runAsync('UPDATE receipts SET image_uri = NULL, updated_at = ? WHERE id = ?', [now(), receiptId]);
  return row.image_uri;
}

/** Delete every saved record taken from one scan image (Receipt history → Delete → with transactions). */
export async function deleteTransactionsForReceipt(db: SQLiteDatabase, receiptId: string) {
  const t = now();
  await db.runAsync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE receipt_id = ? AND deleted_at IS NULL', [t, t, receiptId]);
}

export async function addSuggestions(
  db: SQLiteDatabase,
  source: string,
  drafts: { payload: SuggestionPayload; duplicateOf: string | null }[],
  imageUri: string | null,
) {
  const t = now();
  const batch = uid();
  await db.withTransactionAsync(async () => {
    for (const d of drafts) {
      await db.runAsync(
        `INSERT INTO suggested_txns (id,batch_id,source,payload,status,duplicate_of,image_uri,created_at,updated_at) VALUES (?,?,?,?, 'pending', ?,?,?,?)`,
        [uid(), batch, source, JSON.stringify(d.payload), d.duplicateOf, imageUri, t, t],
      );
    }
  });
  if (drafts.length) notifyDataChanged();
  return batch;
}
export async function listSuggestions(db: SQLiteDatabase, status: 'pending' = 'pending'): Promise<Suggestion[]> {
  const rows = await db.getAllAsync<Omit<Suggestion, 'payload'> & { payload: string }>(
    'SELECT * FROM suggested_txns WHERE status = ? AND deleted_at IS NULL ORDER BY created_at DESC',
    [status],
  );
  return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as SuggestionPayload }));
}
export async function pendingCount(db: SQLiteDatabase) {
  const r = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM suggested_txns WHERE status='pending' AND deleted_at IS NULL");
  return r?.n ?? 0;
}
export async function updateSuggestion(db: SQLiteDatabase, id: string, payload: SuggestionPayload) {
  await db.runAsync('UPDATE suggested_txns SET payload = ?, updated_at = ? WHERE id = ?', [JSON.stringify(payload), now(), id]);
}
export async function setSuggestionStatus(db: SQLiteDatabase, id: string, status: 'saved' | 'dismissed') {
  await db.runAsync('UPDATE suggested_txns SET status = ?, updated_at = ? WHERE id = ?', [status, now(), id]);
}
export async function confirmSuggestion(db: SQLiteDatabase, s: Suggestion, accountId: string) {
  const p = s.payload;
  await saveTransaction(db, {
    type: p.transfer ? 'transfer' : p.type,
    amount: p.amount,
    account_id: p.transfer ? p.transfer.from : p.accountId ?? accountId,
    to_account_id: p.transfer ? p.transfer.to : null,
    category_id: p.transfer ? null : p.categoryId,
    date: p.date,
    time: p.time,
    merchant: p.merchant,
    note: p.note,
    source: s.source,
    receipt_id: p.receiptId ?? null,
  });
  await setSuggestionStatus(db, s.id, 'saved');
}

// ---------- holdings ----------
export function listHoldings(db: SQLiteDatabase) {
  return db.getAllAsync<Holding>('SELECT * FROM holdings WHERE deleted_at IS NULL ORDER BY created_at');
}
export function getHolding(db: SQLiteDatabase, id: string) {
  return db.getFirstAsync<Holding>('SELECT * FROM holdings WHERE id = ?', [id]);
}
export async function saveHolding(db: SQLiteDatabase, h: Omit<Holding, 'id'> & { id?: string }) {
  const t = now();
  const id = h.id ?? uid();
  await db.runAsync(
    `INSERT INTO holdings (id,account_id,asset_class,symbol,name,exchange,quote_currency,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET account_id=excluded.account_id,name=excluded.name,updated_at=excluded.updated_at`,
    [id, h.account_id, h.asset_class, h.symbol, h.name, h.exchange, h.quote_currency, t, t],
  );
  return id;
}
export async function deleteHolding(db: SQLiteDatabase, id: string) {
  const t = now();
  await db.runAsync('UPDATE holdings SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
  await db.runAsync('UPDATE holding_trades SET deleted_at = ?, updated_at = ? WHERE holding_id = ?', [t, t, id]);
}
export function listTrades(db: SQLiteDatabase, holdingId?: string) {
  return db.getAllAsync<Trade>(
    `SELECT * FROM holding_trades WHERE deleted_at IS NULL ${holdingId ? 'AND holding_id = ?' : ''} ORDER BY trade_date DESC, created_at DESC`,
    holdingId ? [holdingId] : [],
  );
}

/**
 * Record a trade. If `fundingAccountId` is set on a buy, money moves from that account into the
 * investment account as a transfer, so net worth is unchanged and nothing counts as spending.
 * Sells / dividends with `fundingAccountId` move the proceeds back out the same way.
 */
export async function addTrade(
  db: SQLiteDatabase,
  holding: Holding,
  tr: Omit<Trade, 'id' | 'holding_id' | 'transfer_txn_id' | 'created_at'>,
  fundingAccountId: string | null,
  label: string,
) {
  const t = now();
  const id = uid();
  await db.withTransactionAsync(async () => {
    let transferId: string | null = null;
    if (fundingAccountId && tr.kind !== 'opening') {
      const gross = tr.kind === 'dividend' ? tr.price - tr.fee : tr.kind === 'buy' ? tr.qty * tr.price + tr.fee : tr.qty * tr.price - tr.fee;
      const amount = Math.round(gross * tr.fx_rate * 100);
      const out = tr.kind === 'buy';
      transferId = await saveTransaction(db, {
        type: 'transfer',
        amount,
        account_id: out ? fundingAccountId : holding.account_id,
        to_account_id: out ? holding.account_id : fundingAccountId,
        category_id: null,
        date: tr.trade_date,
        time: null,
        merchant: `${tr.kind === 'buy' ? 'Buy' : tr.kind === 'sell' ? 'Sell' : 'Dividend'} ${label}`,
        note: null,
        source: 'investment',
      });
    }
    await db.runAsync(
      `INSERT INTO holding_trades (id,holding_id,kind,qty,price,fee,fx_rate,trade_date,transfer_txn_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, holding.id, tr.kind, tr.qty, tr.price, tr.fee, tr.fx_rate, tr.trade_date, transferId, t, t],
    );
  });
  return id;
}
export async function deleteTrade(db: SQLiteDatabase, trade: Trade) {
  const t = now();
  await db.runAsync('UPDATE holding_trades SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, trade.id]);
  if (trade.transfer_txn_id) await deleteTransaction(db, trade.transfer_txn_id);
}

// ---------- manual asset values ----------
export async function addBalanceEntry(db: SQLiteDatabase, accountId: string, value: number, asOf: string) {
  const t = now();
  await db.runAsync(
    `INSERT INTO balance_entries (id,account_id,value,as_of,created_at,updated_at) VALUES (?,?,?,?,?,?)`,
    [uid(), accountId, value, asOf, t, t],
  );
}
export function balanceEntries(db: SQLiteDatabase, accountId: string) {
  return db.getAllAsync<{ id: string; value: number; as_of: string }>(
    'SELECT id, value, as_of FROM balance_entries WHERE account_id = ? AND deleted_at IS NULL ORDER BY as_of DESC, created_at DESC',
    [accountId],
  );
}
export async function latestBalanceEntries(db: SQLiteDatabase): Promise<Map<string, { value: number; as_of: string }>> {
  const rows = await db.getAllAsync<{ account_id: string; value: number; as_of: string }>(
    `SELECT b.account_id, b.value, b.as_of FROM balance_entries b
     WHERE b.deleted_at IS NULL AND b.id = (SELECT b2.id FROM balance_entries b2 WHERE b2.account_id = b.account_id AND b2.deleted_at IS NULL
                                           ORDER BY b2.as_of DESC, b2.created_at DESC LIMIT 1)`,
  );
  return new Map(rows.map((r) => [r.account_id, { value: r.value, as_of: r.as_of }]));
}

// ---------- prices / fx ----------
export async function cachedPrices(db: SQLiteDatabase): Promise<Map<string, PriceRow>> {
  const rows = await db.getAllAsync<PriceRow>('SELECT * FROM price_cache');
  return new Map(rows.map((r) => [r.symbol, r]));
}
export async function upsertPrice(db: SQLiteDatabase, p: PriceRow) {
  await db.runAsync('INSERT OR REPLACE INTO price_cache (symbol,price,currency,price_myr,change_pct,as_of) VALUES (?,?,?,?,?,?)', [
    p.symbol, p.price, p.currency, p.price_myr, p.change_pct, p.as_of,
  ]);
}
export async function cachedFx(db: SQLiteDatabase): Promise<Map<string, { rate_myr: number; as_of: string }>> {
  const rows = await db.getAllAsync<{ code: string; rate_myr: number; as_of: string }>('SELECT * FROM fx_cache');
  return new Map(rows.map((r) => [r.code, r]));
}
export async function upsertFx(db: SQLiteDatabase, code: string, rate: number) {
  await db.runAsync('INSERT OR REPLACE INTO fx_cache (code, rate_myr, as_of) VALUES (?,?,?)', [code, rate, now()]);
}

// ---------- snapshots ----------
export async function upsertSnapshot(db: SQLiteDatabase, s: { date: string; assets: number; liabilities: number; net: number; byClass: Record<string, number> }) {
  await db.runAsync(
    'INSERT OR REPLACE INTO net_worth_snapshots (date,assets,liabilities,net,by_class,created_at) VALUES (?,?,?,?,?,?)',
    [s.date, s.assets, s.liabilities, s.net, JSON.stringify(s.byClass), now()],
  );
}
export function listSnapshots(db: SQLiteDatabase, from?: string) {
  return db.getAllAsync<{ date: string; assets: number; liabilities: number; net: number }>(
    `SELECT date, assets, liabilities, net FROM net_worth_snapshots ${from ? 'WHERE date >= ?' : ''} ORDER BY date`,
    from ? [from] : [],
  );
}

// ---------- debts (splits) ----------
/** What is still open: owed to me, and what I owe. Cents, both positive. */
export async function openDebtTotals(db: SQLiteDatabase): Promise<{ owedToMe: number; iOwe: number }> {
  const r = await db.getFirstAsync<{ owed: number | null; owe: number | null }>(
    `SELECT SUM(CASE WHEN direction='owed_to_me' THEN amount - settled_amount END) AS owed,
            SUM(CASE WHEN direction='i_owe' THEN amount - settled_amount END) AS owe
     FROM debts WHERE deleted_at IS NULL AND status = 'open'`,
  );
  return { owedToMe: Math.max(0, r?.owed ?? 0), iOwe: Math.max(0, r?.owe ?? 0) };
}

// ---------- backup ----------
export const BACKUP_TABLES = [
  'settings', 'accounts', 'categories', 'transactions', 'receipts', 'receipt_items', 'suggested_txns', 'merchant_memory',
  'budgets', 'holdings', 'holding_trades', 'balance_entries', 'price_cache', 'fx_cache', 'net_worth_snapshots',
  // v2 (schema 3). scan_jobs and notif_log are working queues, not records, so they stay out of backups.
  'people', 'splits', 'split_shares', 'debts', 'trips', 'goals', 'goal_entries', 'notif_apps',
  // schema 4
  'recurring',
] as const;

export const LOCAL_DATA_TABLES = [...BACKUP_TABLES, 'notif_log', 'scan_jobs', 'ai_cache'] as const;

export async function clearUserRecords(db: SQLiteDatabase) {
  await db.withTransactionAsync(async () => {
    await db.execAsync(LOCAL_DATA_TABLES.map((table) => `DELETE FROM ${table};`).join('\n'));
    await seedDefaultCategories(db);
  });
}
