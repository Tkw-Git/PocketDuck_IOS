// Savings goals. A goal either follows one account's balance (e.g. ASB, a savings account) or counts
// money you mark as set aside (no account changes; it's a tracker).
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import { computeNetWorth } from './networth';
import { goalProgress, type GoalProgress } from '../lib/goals';
import { today } from '../lib/dates';

export interface Goal {
  id: string;
  name: string;
  target: number;
  target_date: string | null;
  account_id: string | null;
  status: 'active' | 'done';
}

export interface GoalView extends Goal {
  progress: GoalProgress;
  accountName: string | null;
}

export interface GoalEntry {
  id: string;
  goal_id: string;
  amount: number;
  date: string;
  note: string | null;
}

const now = () => new Date().toISOString();

export async function listGoals(db: SQLiteDatabase): Promise<GoalView[]> {
  const goals = await db.getAllAsync<Goal>('SELECT id,name,target,target_date,account_id,status FROM goals WHERE deleted_at IS NULL ORDER BY created_at');
  if (!goals.length) return [];
  const sums = new Map(
    (await db.getAllAsync<{ goal_id: string; s: number }>('SELECT goal_id, SUM(amount) AS s FROM goal_entries WHERE deleted_at IS NULL GROUP BY goal_id')).map((r) => [r.goal_id, r.s]),
  );
  // Account values the same way Net Worth shows them (investments at market value, assets at their latest value).
  const linked = goals.some((g) => g.account_id);
  const nw = linked ? await computeNetWorth(db) : null;
  const value = new Map(nw?.accounts.map((a) => [a.account.id, { v: a.value, name: a.account.name }]) ?? []);
  const t = today();
  return goals.map((g) => {
    const acc = g.account_id ? value.get(g.account_id) : undefined;
    const saved = g.account_id ? acc?.v ?? 0 : sums.get(g.id) ?? 0;
    return { ...g, progress: goalProgress(saved, g.target, g.target_date, t), accountName: acc?.name ?? null };
  });
}

export async function getGoal(db: SQLiteDatabase, id: string): Promise<GoalView | null> {
  return (await listGoals(db)).find((g) => g.id === id) ?? null;
}

export async function saveGoal(db: SQLiteDatabase, g: Omit<Goal, 'id' | 'status'> & { id?: string; status?: Goal['status'] }): Promise<string> {
  if (!g.name.trim()) throw new Error('Give the goal a name.');
  if (!(g.target > 0)) throw new Error('Enter a target above RM 0.');
  const id = g.id ?? repo.uid();
  const t = now();
  await db.runAsync(
    `INSERT INTO goals (id,name,target,target_date,account_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name,target=excluded.target,target_date=excluded.target_date,account_id=excluded.account_id,
       status=excluded.status,updated_at=excluded.updated_at`,
    [id, g.name.trim(), Math.round(g.target), g.target_date, g.account_id, g.status ?? 'active', t, t],
  );
  return id;
}

export async function setGoalStatus(db: SQLiteDatabase, id: string, status: Goal['status']) {
  await db.runAsync('UPDATE goals SET status = ?, updated_at = ? WHERE id = ?', [status, now(), id]);
}

export async function deleteGoal(db: SQLiteDatabase, id: string) {
  const t = now();
  await db.runAsync('UPDATE goals SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

export function listEntries(db: SQLiteDatabase, goalId: string): Promise<GoalEntry[]> {
  return db.getAllAsync<GoalEntry>('SELECT id,goal_id,amount,date,note FROM goal_entries WHERE goal_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC', [goalId]);
}

/** Set aside (positive) or take out (negative) money for a goal that isn't linked to an account. */
export async function addEntry(db: SQLiteDatabase, goalId: string, amount: number, date: string, note: string | null) {
  if (!amount) throw new Error('Enter an amount.');
  const t = now();
  await db.runAsync('INSERT INTO goal_entries (id,goal_id,amount,date,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', [repo.uid(), goalId, Math.round(amount), date, note, t, t]);
}

export async function deleteEntry(db: SQLiteDatabase, id: string) {
  const t = now();
  await db.runAsync('UPDATE goal_entries SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}
