// Trips: dates, a currency and its rate, an optional RM budget. Records between the dates are tagged to the trip.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import type { Txn } from '../db/repo';
import { fxRateFor } from './networth';
import { tripOn } from '../lib/trips';

export interface Trip {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  currency: string;
  fx_rate: number | null; // RM per 1 unit; null = use today's rate
  budget: number | null; // RM sen
}

const now = () => new Date().toISOString();

export function listTrips(db: SQLiteDatabase): Promise<Trip[]> {
  return db.getAllAsync<Trip>('SELECT id,name,start_date,end_date,currency,fx_rate,budget FROM trips WHERE deleted_at IS NULL ORDER BY start_date DESC');
}

export function getTrip(db: SQLiteDatabase, id: string): Promise<Trip | null> {
  return db.getFirstAsync<Trip>('SELECT id,name,start_date,end_date,currency,fx_rate,budget FROM trips WHERE id = ? AND deleted_at IS NULL', [id]);
}

export async function saveTrip(db: SQLiteDatabase, t: Omit<Trip, 'id'> & { id?: string }): Promise<string> {
  if (!t.name.trim()) throw new Error('Give the trip a name.');
  if (t.end_date < t.start_date) throw new Error('The trip ends before it starts.');
  const id = t.id ?? repo.uid();
  const ts = now();
  await db.runAsync(
    `INSERT INTO trips (id,name,start_date,end_date,currency,fx_rate,budget,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name,start_date=excluded.start_date,end_date=excluded.end_date,currency=excluded.currency,
       fx_rate=excluded.fx_rate,budget=excluded.budget,updated_at=excluded.updated_at`,
    [id, t.name.trim(), t.start_date, t.end_date, t.currency.toUpperCase(), t.fx_rate, t.budget, ts, ts],
  );
  // Tag records already saved between the dates (spending and income; not transfers).
  await db.runAsync(
    `UPDATE transactions SET trip_id = ?, updated_at = ? WHERE deleted_at IS NULL AND trip_id IS NULL AND type IN ('expense','income')
       AND date BETWEEN ? AND ?`,
    [id, ts, t.start_date, t.end_date],
  );
  return id;
}

/** Deleting a trip keeps its records; they just lose the trip tag. */
export async function deleteTrip(db: SQLiteDatabase, id: string) {
  const ts = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE trips SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, id]);
    await db.runAsync('UPDATE transactions SET trip_id = NULL, updated_at = ? WHERE trip_id = ?', [ts, id]);
  });
}

/**
 * The trip's spending: records tagged to it and dated inside its From–To dates. A record moved to another
 * date, or left outside when the trip is shortened, keeps its tag but no longer counts.
 */
export function tripTransactions(db: SQLiteDatabase, id: string): Promise<Txn[]> {
  return db.getAllAsync<Txn>(
    `SELECT t.* FROM transactions t JOIN trips p ON p.id = t.trip_id
      WHERE t.trip_id = ? AND t.deleted_at IS NULL AND t.type = 'expense' AND t.date BETWEEN p.start_date AND p.end_date
      ORDER BY t.date DESC, COALESCE(t.time,'') DESC`,
    [id],
  );
}

/** The trip a date falls in, with the rate to use (the trip's own, else today's market rate). */
export async function tripForDate(db: SQLiteDatabase, date: string): Promise<(Trip & { rate: number | null }) | null> {
  const t = tripOn(await listTrips(db), date);
  if (!t) return null;
  if (t.currency === 'MYR') return { ...t, rate: 1 };
  if (t.fx_rate) return { ...t, rate: t.fx_rate };
  try {
    return { ...t, rate: await fxRateFor(db, t.currency) };
  } catch {
    return { ...t, rate: null }; // offline and nothing cached: the user types RM instead
  }
}

/** Today's market rate for the trip form (null when offline with nothing cached). */
export async function liveRate(db: SQLiteDatabase, code: string): Promise<number | null> {
  if (code.toUpperCase() === 'MYR') return 1;
  try {
    return await fxRateFor(db, code);
  } catch {
    return null;
  }
}
