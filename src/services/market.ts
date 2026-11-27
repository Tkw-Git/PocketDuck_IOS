// Route market-data calls through the PocketDuck Worker when one is configured, otherwise call the sources directly.
import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting } from '../db/repo';
import { fxToMyr, getQuotes, priceHistory, searchSymbols, type Quote, type SymbolResult } from '../lib/marketdata';

async function base(db: SQLiteDatabase): Promise<string | null> {
  const u = await getSetting(db, 'worker_url');
  return u ? u.replace(/\/$/, '') : null;
}

export async function marketSearch(db: SQLiteDatabase, q: string): Promise<SymbolResult[]> {
  const b = await base(db);
  if (b) {
    try {
      const res = await fetch(`${b}/search?q=${encodeURIComponent(q)}`);
      if (res.ok) return ((await res.json()) as { results: SymbolResult[] }).results;
    } catch {
      // fall through to direct
    }
  }
  return searchSymbols(q);
}

export async function marketQuotes(db: SQLiteDatabase, symbols: string[]): Promise<{ quotes: Quote[]; fx: Record<string, number>; errors: string[] }> {
  const b = await base(db);
  if (b) {
    try {
      const res = await fetch(`${b}/quotes?symbols=${encodeURIComponent(symbols.join(','))}`);
      if (res.ok) return await res.json();
    } catch {
      // fall through to direct
    }
  }
  return getQuotes(symbols);
}

/** ~30 daily closes for the holding sparkline. */
export async function marketHistory(db: SQLiteDatabase, symbol: string): Promise<number[]> {
  const b = await base(db);
  if (b) {
    try {
      const res = await fetch(`${b}/history?symbol=${encodeURIComponent(symbol)}`);
      if (res.ok) return ((await res.json()) as { closes: number[] }).closes;
    } catch {
      // fall through to direct
    }
  }
  return priceHistory(symbol);
}

/** 1 unit of `code` in MYR. */
export async function marketFx(db: SQLiteDatabase, code: string): Promise<number> {
  const b = await base(db);
  if (b) {
    try {
      const res = await fetch(`${b}/fx?code=${encodeURIComponent(code)}`);
      if (res.ok) {
        const r = ((await res.json()) as { rate: number }).rate;
        if (typeof r === 'number' && r > 0) return r;
      }
    } catch {
      // fall through to direct
    }
  }
  return fxToMyr(code);
}
