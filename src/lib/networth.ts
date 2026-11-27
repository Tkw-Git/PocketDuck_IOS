import type { Cents } from './money';
import { addDays, daysBetween } from './dates';

export type TradeKind = 'opening' | 'buy' | 'sell' | 'dividend';

export interface TradeInput {
  kind: TradeKind;
  qty: number; // units (dividend: ignored)
  price: number; // per unit in quote currency (dividend: total amount)
  fee: number; // quote currency
  fxRate: number; // quote currency -> MYR at trade time (1 for MYR)
  tradeDate: string;
  /** Insertion time; orders trades that share a trade date (e.g. buy then sell on the same day). */
  createdAt?: string;
}

export interface Position {
  qty: number;
  costBasis: Cents; // MYR, for the units still held
  avgCost: number; // MYR per unit
  realised: Cents; // MYR from sells
  dividends: Cents; // MYR
  /** Net cash moved through the investment account by buy/sell/dividend (opening trades excluded). */
  cashEffect: Cents;
}

/** Average-cost method, the convention most Malaysian retail brokers display. */
export function positionFromTrades(trades: TradeInput[]): Position {
  // Replay oldest first: by trade date, then by entry time, then by input order (stable).
  const sorted = trades
    .map((t, i) => ({ t, i }))
    .sort(
      (a, b) =>
        a.t.tradeDate.localeCompare(b.t.tradeDate) ||
        (a.t.createdAt ?? '').localeCompare(b.t.createdAt ?? '') ||
        a.i - b.i,
    )
    .map((x) => x.t);
  let qty = 0;
  let cost = 0; // MYR float
  let realised = 0;
  let dividends = 0;
  let cash = 0;
  for (const t of sorted) {
    const fx = t.fxRate || 1;
    if (t.kind === 'buy' || t.kind === 'opening') {
      const c = (t.qty * t.price + (t.fee || 0)) * fx;
      qty += t.qty;
      cost += c;
      if (t.kind === 'buy') cash -= c;
    } else if (t.kind === 'sell') {
      const sellQty = Math.min(t.qty, qty);
      const avg = qty > 0 ? cost / qty : 0;
      const proceeds = (sellQty * t.price - (t.fee || 0)) * fx;
      realised += proceeds - avg * sellQty;
      cost -= avg * sellQty;
      qty -= sellQty;
      cash += proceeds;
    } else if (t.kind === 'dividend') {
      const d = (t.price - (t.fee || 0)) * fx;
      dividends += d;
      cash += d;
    }
    if (qty < 1e-9) {
      qty = 0;
      cost = 0;
    }
  }
  return {
    qty,
    costBasis: Math.round(cost * 100),
    avgCost: qty > 0 ? cost / qty : 0,
    realised: Math.round(realised * 100),
    dividends: Math.round(dividends * 100),
    cashEffect: Math.round(cash * 100),
  };
}

export function marketValue(qty: number, priceMyr: number | null | undefined): Cents | null {
  if (priceMyr === null || priceMyr === undefined || !Number.isFinite(priceMyr)) return null;
  return Math.round(qty * priceMyr * 100);
}

/** Simple-interest accrual for fixed deposits, capped at maturity. */
export function accrueSimple(value: Cents, ratePct: number | null | undefined, from: string, to: string, maturity?: string | null): Cents {
  if (!ratePct || ratePct <= 0) return value;
  const end = maturity && maturity < to ? maturity : to;
  const days = Math.max(0, daysBetween(from, end));
  return Math.round(value * (1 + (ratePct / 100) * (days / 365)));
}

export const TROY_OUNCE_GRAMS = 31.1034768;

export interface Snapshot {
  date: string;
  assets: Cents;
  liabilities: Cents;
  net: Cents;
}

/** Fill missing days with the previous known snapshot so the chart has no gaps. */
export function fillDaily(snaps: Snapshot[], from: string, to: string): Snapshot[] {
  const byDate = new Map(snaps.map((s) => [s.date, s]));
  const sorted = [...snaps].sort((a, b) => a.date.localeCompare(b.date));
  let last: Snapshot | undefined = [...sorted].reverse().find((s) => s.date < from);
  const out: Snapshot[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const s = byDate.get(d);
    if (s) last = s;
    if (last) out.push({ ...last, date: d });
  }
  return out;
}

export type AssetClass =
  | 'cash'
  | 'ewallet'
  | 'stock'
  | 'crypto'
  | 'gold'
  | 'retirement'
  | 'property'
  | 'other'
  | 'receivable'
  | 'liability';

export const CLASS_LABEL: Record<AssetClass, string> = {
  cash: 'Cash & Bank',
  ewallet: 'E-wallet',
  stock: 'Stocks & ETFs',
  crypto: 'Crypto',
  gold: 'Gold',
  retirement: 'EPF / ASB / Unit trust',
  property: 'Property & Vehicles',
  other: 'Other assets',
  receivable: 'Owed to you',
  liability: 'Liabilities',
};

/** Debt accounts stay listed under Liabilities even when paid off; other accounts only when overdrawn. */
/**
 * Only credit cards and loans are debts. Cash, bank and e-wallet accounts stay in their own section even
 * when overdrawn (a negative balance shows in red and lowers total assets) — B3, 24 Nov 2026.
 * `value` is kept in the signature for callers; it no longer changes the answer.
 */
export function showAsLiability(accountType: string, _value?: number): boolean {
  return accountType === 'credit' || accountType === 'loan';
}

/**
 * Day change as a share of what the investments were worth before today's move
 * (not of net worth, which can be small or negative). Null when there is nothing to compare against.
 */
export function dayChangePct(dayChange: number, investedNow: number): number | null {
  const before = investedNow - dayChange;
  return before > 0 ? dayChange / before : null;
}

/** "Today" line for Home and Net Worth: RM change plus the investments-based %, or no % when there is nothing to compare. */
export function todayLine(dayChange: number, investedNow: number): { cents: number; pct: number | null } | null {
  if (!dayChange) return null;
  return { cents: dayChange, pct: dayChangePct(dayChange, investedNow) };
}

/** Uninvested cash in investment accounts (sale proceeds, dividends, top-ups), one line per account. */
export function uninvestedCash<T extends { account: { type: string; include_in_networth: number }; cash: number }>(accounts: T[]): T[] {
  return accounts.filter((a) => a.account.type === 'investment' && a.account.include_in_networth && Math.abs(a.cash) >= 1);
}
