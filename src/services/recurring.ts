// Repeating records: salary, rent, subscriptions. Due dates are added when the app opens (and by the daily task).
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import { dueDates, nextAfter } from '../lib/recurring';
import { merchantKey } from '../lib/merchant';
import { today } from '../lib/dates';
import { isResettingData } from './resetState';

export interface Recurring {
  id: string;
  type: 'expense' | 'income';
  amount: number;
  account_id: string;
  category_id: string | null;
  merchant: string;
  note: string | null;
  day: number;
  next_date: string;
  end_date: string | null;
  auto: number;
  paused: number;
}

const now = () => new Date().toISOString();
const COLS = 'id,type,amount,account_id,category_id,merchant,note,day,next_date,end_date,auto,paused';

export function listRecurring(db: SQLiteDatabase): Promise<Recurring[]> {
  return db.getAllAsync<Recurring>(`SELECT ${COLS} FROM recurring WHERE deleted_at IS NULL ORDER BY type DESC, day`);
}

export function getRecurring(db: SQLiteDatabase, id: string): Promise<Recurring | null> {
  return db.getFirstAsync<Recurring>(`SELECT ${COLS} FROM recurring WHERE id = ? AND deleted_at IS NULL`, [id]);
}

/** Make a saved income/expense repeat every month on its day. The next one is added next month. */
export async function repeatTransaction(db: SQLiteDatabase, txnId: string, auto: boolean): Promise<string> {
  const t = await repo.getTransaction(db, txnId);
  if (!t || (t.type !== 'expense' && t.type !== 'income')) throw new Error('Only income and expenses can repeat.');
  const id = t.recurring_id ?? repo.uid();
  const day = Number(t.date.slice(8, 10));
  const ts = now();
  await db.runAsync(
    `INSERT INTO recurring (id,type,amount,account_id,category_id,merchant,note,day,next_date,end_date,auto,paused,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,NULL,?,0,?,?)
     ON CONFLICT(id) DO UPDATE SET type=excluded.type,amount=excluded.amount,account_id=excluded.account_id,category_id=excluded.category_id,
       merchant=excluded.merchant,note=excluded.note,day=excluded.day,next_date=excluded.next_date,auto=excluded.auto,paused=0,deleted_at=NULL,updated_at=excluded.updated_at`,
    [id, t.type, t.amount, t.account_id, t.category_id, t.merchant, t.note, day, nextAfter(t.date, day), auto ? 1 : 0, ts, ts],
  );
  await db.runAsync('UPDATE transactions SET recurring_id = ? WHERE id = ?', [id, txnId]);
  return id;
}

export async function updateRecurring(db: SQLiteDatabase, id: string, patch: Partial<Pick<Recurring, 'amount' | 'day' | 'auto' | 'paused' | 'end_date' | 'next_date'>>) {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  await db.runAsync(`UPDATE recurring SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...keys.map((k) => patch[k] as string | number | null), now(), id]);
}

/** Stop repeating. Records already added stay. */
export async function stopRecurring(db: SQLiteDatabase, id: string) {
  const ts = now();
  await db.runAsync('UPDATE recurring SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, id]);
}

export interface RecurringAdded {
  recurringId: string;
  name: string;
  amount: number;
  type: 'expense' | 'income';
  txnIds: string[];
  queued: number; // dates put in the Review queue ("ask me first")
}

let running: Promise<RecurringAdded[]> | null = null;
export const pendingRecurringRun = () => running;

/** Add every due date up to today. Safe to call often (one run at a time). */
export function runDueRecurring(db: SQLiteDatabase): Promise<RecurringAdded[]> {
  if (isResettingData()) return Promise.resolve([]);
  running ??= run(db).finally(() => {
    running = null;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<RecurringAdded[]> {
  const t = today();
  const out: RecurringAdded[] = [];
  for (const r of await listRecurring(db)) {
    if (r.paused) continue;
    const { due, next } = dueDates(r.next_date, r.day, t, r.end_date);
    if (!due.length) continue;
    const added: RecurringAdded = { recurringId: r.id, name: r.merchant || (r.type === 'income' ? 'Income' : 'Bill'), amount: r.amount, type: r.type, txnIds: [], queued: 0 };
    await db.withTransactionAsync(async () => {
      for (const date of due) {
        if (r.auto) {
          const id = await repo.saveTransaction(db, {
            type: r.type, amount: r.amount, account_id: r.account_id, to_account_id: null, category_id: r.category_id,
            date, time: null, merchant: r.merchant, note: r.note, source: 'recurring', receipt_id: null,
          });
          await db.runAsync('UPDATE transactions SET recurring_id = ? WHERE id = ?', [r.id, id]);
          added.txnIds.push(id);
        } else {
          await repo.addSuggestions(
            db,
            'recurring',
            [{ payload: { type: r.type, amount: r.amount, date, time: null, merchant: r.merchant, merchantKey: merchantKey(r.merchant), categoryId: r.category_id, note: r.note, method: 'Repeats monthly', accountId: r.account_id }, duplicateOf: null }],
            null,
          );
          added.queued++;
        }
      }
      // Move on even if this run stopped at the cap; the rest are added next time.
      await db.runAsync('UPDATE recurring SET next_date = ?, updated_at = ? WHERE id = ?', [next, now(), r.id]);
    });
    out.push(added);
  }
  return out;
}
