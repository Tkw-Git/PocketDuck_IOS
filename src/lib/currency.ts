// Multi-currency accounts (pure, unit-tested). One currency per account, like Pip: "Cash" holds RM and
// "Cash CNY" holds yuan, side by side. Records keep `amount` in RM (at the rate on the day they were saved),
// so spending, budgets and trips stay in RM; a foreign account's own balance is kept in its own minor units
// (orig_amount on the record), and net worth converts it at today's rate.
import { TRIP_CURRENCIES, currencyInfo } from './trips';

export const BASE_CURRENCY = 'MYR';

/** Account types that can be held in another currency. Cards, loans, investments and assets stay in RM. */
export const CURRENCY_ACCOUNT_TYPES = ['cash', 'bank', 'ewallet'] as const;
export const canHoldCurrency = (type: string) => (CURRENCY_ACCOUNT_TYPES as readonly string[]).includes(type);

/** Upper-case code; anything that is not 3 letters is treated as MYR. */
export function normCode(code?: string | null): string {
  const c = (code ?? '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : BASE_CURRENCY;
}
export const isForeign = (code?: string | null) => normCode(code) !== BASE_CURRENCY;

/** Currencies offered in the account form: the ones you hold first, then the common list. MYR is always first. */
export function currencyChoices(held: string[] = []): string[] {
  const out = [BASE_CURRENCY];
  for (const c of [...held.map(normCode), 'CNY', 'SGD', 'USD', 'THB', ...TRIP_CURRENCIES.map((x) => x.code)]) if (!out.includes(c)) out.push(c);
  return out;
}

export function currencyName(code: string): string {
  const c = normCode(code);
  if (c === BASE_CURRENCY) return 'Ringgit';
  const info = currencyInfo(c);
  return info.name === c ? c : info.name;
}

export const decimalsOf = (code: string) => (normCode(code) === BASE_CURRENCY ? 2 : currencyInfo(normCode(code)).decimals);

/** Minor units of `code` (sen, fen, yen) to RM sen at `rate` (RM per 1 unit). Keeps the sign. */
export function minorToRm(minor: number, code: string, rate: number): number {
  if (!isForeign(code)) return Math.round(minor);
  return Math.round((minor / 10 ** decimalsOf(code)) * rate * 100);
}

/** RM sen to minor units of `code` at `rate` (RM per 1 unit). Keeps the sign. */
export function rmToMinor(sen: number, code: string, rate: number): number {
  if (!isForeign(code)) return Math.round(sen);
  if (!(rate > 0)) return 0;
  return Math.round((sen / 100 / rate) * 10 ** decimalsOf(code));
}

/** Keypad / form value (always "x.yy" × 100) to the currency's minor units. */
export function keypadToMinorUnits(keypadCents: number, code: string): number {
  return Math.round(keypadCents / 10 ** (2 - decimalsOf(code)));
}

/** Minor units back to keypad text ("3000", "10.5", "10.50" → keypad style without trailing zeros). */
export function minorToKeypadText(minor: number, code: string): string {
  const d = decimalsOf(code);
  return String(Math.abs(minor) / 10 ** d);
}

/** Minor units to a form field value with the currency's decimals ("10.00", "3000"). */
export function minorToFieldText(minor: number, code: string): string {
  const d = decimalsOf(code);
  return (minor / 10 ** d).toFixed(d);
}

/**
 * "RM 10.00", "CNY 10.00", "JPY 3,000", "-CNY 5.50". The code (not ¥) so yuan and yen never look alike.
 * `sign` adds "+" to positive amounts.
 */
export function formatCurrency(minor: number, code: string, opts: { sign?: boolean } = {}): string {
  const c = normCode(code);
  const d = decimalsOf(c);
  const neg = minor < 0;
  const body = (Math.abs(minor) / 10 ** d).toLocaleString('en-MY', { minimumFractionDigits: d, maximumFractionDigits: d });
  const prefix = neg ? '-' : opts.sign && minor > 0 ? '+' : '';
  return `${prefix}${c === BASE_CURRENCY ? 'RM' : c} ${body}`;
}

/** "1 CNY = RM 0.620" (4 decimals for small units such as yen and rupiah). */
export function rateText(code: string, rate: number): string {
  const r = rate < 0.1 ? rate.toFixed(4) : rate.toFixed(3);
  return `1 ${normCode(code)} = RM ${r}`;
}

/** Rate between two currencies through RM: units of `to` for 1 unit of `from`. */
export function crossRate(fromRate: number, toRate: number): number {
  return toRate > 0 ? fromRate / toRate : 0;
}

/**
 * What arrives in a transfer between two currencies at market rates: `minor` of `from` in minor units of `to`.
 * Rates are RM per 1 unit (MYR = 1).
 */
export function convertMinor(minor: number, from: string, fromRate: number, to: string, toRate: number): number {
  const sen = minorToRm(minor, from, isForeign(from) ? fromRate : 1);
  return rmToMinor(sen, to, isForeign(to) ? toRate : 1);
}

/** A transfer's money fields from what left `from` and what arrived in `to` (both in their own minor units). */
export interface TransferMoney {
  amount: number; // RM sen: the RM side when one side is RM, else what left at today's rate
  currency: string; // the from account's currency
  orig_amount: number | null;
  orig_currency: string | null;
  fx_rate: number | null;
  to_amount: number | null;
  to_currency: string | null;
}

export function transferMoney(sent: number, from: string, fromRate: number | null, received: number, to: string): TransferMoney {
  const f = normCode(from);
  const t = normCode(to);
  const fromIsRm = f === BASE_CURRENCY;
  const amount = fromIsRm ? sent : t === BASE_CURRENCY ? received : minorToRm(sent, f, fromRate ?? 0);
  return {
    amount,
    currency: f,
    orig_amount: fromIsRm ? null : sent,
    orig_currency: fromIsRm ? null : f,
    fx_rate: fromIsRm ? null : fromRate,
    // Same currency on both sides: the balance query reads what left as what arrived.
    to_amount: f === t || t === BASE_CURRENCY ? null : received,
    to_currency: f === t || t === BASE_CURRENCY ? null : t,
  };
}
