// The span of days Home summarises: a calendar month, or any From–To range (inclusive).
import { addDays, addMonths, daysBetween, daysInMonth, monthLabel, monthOf, parseISODate } from './dates';

export type Period = { kind: 'month'; month: string } | { kind: 'range'; from: string; to: string };

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const monthPeriod = (month: string): Period => ({ kind: 'month', month });

/** A range with its ends in order. */
export function rangePeriod(a: string, b: string): Period {
  return a <= b ? { kind: 'range', from: a, to: b } : { kind: 'range', from: b, to: a };
}

/** First and last day, inclusive ("YYYY-MM-DD"). */
export function periodBounds(p: Period): { from: string; to: string } {
  if (p.kind === 'range') return { from: p.from, to: p.to };
  return { from: `${p.month}-01`, to: `${p.month}-${String(daysInMonth(p.month)).padStart(2, '0')}` };
}

/** "November 2026", "24 Nov 2026", "3 – 9 Nov 2026", "28 Oct – 3 Nov 2026", "28 Dec 2025 – 3 Jan 2026". */
export function periodLabel(p: Period, todayISO: string): string {
  if (p.kind === 'month') return monthLabel(p.month);
  if (p.from === p.to && p.from === todayISO) return 'Today';
  const a = parseISODate(p.from);
  const b = parseISODate(p.to);
  const day = (d: Date) => `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  if (p.from === p.to) return `${day(a)} ${a.getFullYear()}`;
  if (a.getFullYear() !== b.getFullYear()) return `${day(a)} ${a.getFullYear()} – ${day(b)} ${b.getFullYear()}`;
  if (a.getMonth() !== b.getMonth()) return `${day(a)} – ${day(b)} ${b.getFullYear()}`;
  return `${a.getDate()} – ${day(b)} ${b.getFullYear()}`;
}

/** Previous / next period of the same shape: a month steps by a month, a range by its own length. */
export function shiftPeriod(p: Period, dir: -1 | 1): Period {
  if (p.kind === 'month') return monthPeriod(addMonths(p.month, dir));
  const len = daysBetween(p.from, p.to) + 1;
  return { kind: 'range', from: addDays(p.from, dir * len), to: addDays(p.to, dir * len) };
}

export function samePeriod(a: Period, b: Period): boolean {
  if (a.kind === 'month' && b.kind === 'month') return a.month === b.month;
  if (a.kind === 'range' && b.kind === 'range') return a.from === b.from && a.to === b.to;
  return false;
}

export const isThisMonth = (p: Period, todayISO: string) => p.kind === 'month' && p.month === monthOf(todayISO);

export type Preset = { key: string; label: string; period: Period };

/** Quick choices in the period sheet. Weeks start on Monday. */
export function presets(todayISO: string): Preset[] {
  const month = monthOf(todayISO);
  const monday = addDays(todayISO, -((parseISODate(todayISO).getDay() + 6) % 7));
  return [
    { key: 'this-month', label: 'This month', period: monthPeriod(month) },
    { key: 'last-month', label: 'Last month', period: monthPeriod(addMonths(month, -1)) },
    { key: 'this-week', label: 'This week', period: rangePeriod(monday, todayISO) },
    { key: 'today', label: 'Today', period: rangePeriod(todayISO, todayISO) },
    { key: 'last-30', label: 'Last 30 days', period: rangePeriod(addDays(todayISO, -29), todayISO) },
  ];
}
