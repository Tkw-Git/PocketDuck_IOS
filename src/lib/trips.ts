// Trips (pure, unit-tested). A spend abroad keeps its original amount + rate; every total stays in RM.
import { daysBetween } from './dates';

/** Currencies offered first (Tkw can type any 3-letter code). Decimals = minor units. */
export const TRIP_CURRENCIES: { code: string; symbol: string; name: string; decimals: number }[] = [
  { code: 'JPY', symbol: '¥', name: 'Japanese yen', decimals: 0 },
  { code: 'THB', symbol: '฿', name: 'Thai baht', decimals: 2 },
  { code: 'SGD', symbol: 'S$', name: 'Singapore dollar', decimals: 2 },
  { code: 'IDR', symbol: 'Rp', name: 'Indonesian rupiah', decimals: 0 },
  { code: 'KRW', symbol: '₩', name: 'Korean won', decimals: 0 },
  { code: 'TWD', symbol: 'NT$', name: 'Taiwan dollar', decimals: 2 },
  { code: 'CNY', symbol: '¥', name: 'Chinese yuan', decimals: 2 },
  { code: 'HKD', symbol: 'HK$', name: 'Hong Kong dollar', decimals: 2 },
  { code: 'VND', symbol: '₫', name: 'Vietnamese dong', decimals: 0 },
  { code: 'AUD', symbol: 'A$', name: 'Australian dollar', decimals: 2 },
  { code: 'GBP', symbol: '£', name: 'British pound', decimals: 2 },
  { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 },
  { code: 'USD', symbol: 'US$', name: 'US dollar', decimals: 2 },
  { code: 'MYR', symbol: 'RM', name: 'Ringgit (no conversion)', decimals: 2 },
];

export function currencyInfo(code: string) {
  return TRIP_CURRENCIES.find((c) => c.code === code.toUpperCase()) ?? { code: code.toUpperCase(), symbol: code.toUpperCase(), name: code.toUpperCase(), decimals: 2 };
}

/** Amount typed on the keypad (always stored as "x.yy" → value × 100) to the currency's minor units. */
export function keypadToMinor(keypadCents: number, code: string): number {
  const d = currencyInfo(code).decimals;
  return Math.round(keypadCents / 10 ** (2 - d));
}

/** Original amount (minor units) → RM sen at `rate` (RM per 1 unit). */
export function toRm(minor: number, code: string, rate: number): number {
  const units = minor / 10 ** currencyInfo(code).decimals;
  return Math.round(units * rate * 100);
}

/** "¥1,200" / "฿350.50" */
export function formatForeign(minor: number, code: string): string {
  const c = currencyInfo(code);
  const units = minor / 10 ** c.decimals;
  return `${c.symbol}${units.toLocaleString('en-MY', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals })}`;
}

export interface TripLike {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

/** The trip a date falls in (the shortest one if trips overlap). */
export function tripOn<T extends TripLike>(trips: T[], date: string): T | null {
  const hits = trips.filter((t) => t.start_date <= date && date <= t.end_date);
  hits.sort((a, b) => daysBetween(a.start_date, a.end_date) - daysBetween(b.start_date, b.end_date));
  return hits[0] ?? null;
}

export function tripLength(t: TripLike): number {
  return daysBetween(t.start_date, t.end_date) + 1;
}

/** "Day 3 of 7", "In 5 days", "Ended" */
export function tripStatus(t: TripLike, today: string): { phase: 'upcoming' | 'now' | 'past'; label: string } {
  const len = tripLength(t);
  if (today < t.start_date) {
    const n = daysBetween(today, t.start_date);
    return { phase: 'upcoming', label: n === 1 ? 'Starts tomorrow' : `Starts in ${n} days` };
  }
  if (today > t.end_date) return { phase: 'past', label: `${len} day${len > 1 ? 's' : ''}` };
  return { phase: 'now', label: `Day ${daysBetween(t.start_date, today) + 1} of ${len}` };
}

export interface TripTxn {
  amount: number; // RM sen
  orig_amount?: number | null;
  orig_currency?: string | null;
  category_id: string | null;
  date: string;
}

export interface TripSummary {
  rm: number;
  foreign: number; // minor units in the trip currency (spends recorded in it)
  perDay: number; // RM sen per day so far (or for the whole trip once it has ended)
  byCategory: { key: string | null; rm: number }[];
  byDay: { date: string; rm: number }[];
  budgetUsed: number | null; // 0..1+
}

export function summariseTrip(t: TripLike & { currency: string; budget: number | null }, txns: TripTxn[], today: string): TripSummary {
  const rm = txns.reduce((s, x) => s + x.amount, 0);
  const foreign = txns.filter((x) => x.orig_currency === t.currency && x.orig_amount != null).reduce((s, x) => s + (x.orig_amount ?? 0), 0);
  const cat = new Map<string | null, number>();
  const day = new Map<string, number>();
  for (const x of txns) {
    cat.set(x.category_id, (cat.get(x.category_id) ?? 0) + x.amount);
    day.set(x.date, (day.get(x.date) ?? 0) + x.amount);
  }
  const end = today < t.end_date ? today : t.end_date;
  const daysSoFar = today < t.start_date ? 1 : Math.max(1, daysBetween(t.start_date, end) + 1);
  return {
    rm,
    foreign,
    perDay: Math.round(rm / daysSoFar),
    byCategory: [...cat.entries()].map(([key, v]) => ({ key, rm: v })).sort((a, b) => b.rm - a.rm),
    byDay: [...day.entries()].map(([date, v]) => ({ date, rm: v })).sort((a, b) => a.date.localeCompare(b.date)),
    budgetUsed: t.budget ? rm / t.budget : null,
  };
}

/** Rate text: "1 JPY = RM 0.0301" */
export function rateLabel(code: string, rate: number): string {
  return `1 ${code} = RM ${rate < 0.1 ? rate.toFixed(4) : rate.toFixed(3)}`;
}
