// Repeating records (pure, unit-tested): "every month on day 25". Days 29–31 use the month's last day when shorter.
import { daysInMonth } from './dates';

/** The date in `month` (YYYY-MM) for repeat day `day`. */
export function dateInMonth(month: string, day: number): string {
  const d = Math.min(Math.max(1, day), daysInMonth(month));
  return `${month}-${String(d).padStart(2, '0')}`;
}

function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** The first repeat date strictly after `after`. */
export function nextAfter(after: string, day: number): string {
  const month = after.slice(0, 7);
  const here = dateInMonth(month, day);
  return here > after ? here : dateInMonth(nextMonth(month), day);
}

/**
 * Dates due up to and including `today`, starting at `next` (oldest first), plus the new next date.
 * Stops at `end` (inclusive) and after `cap` dates so a long-closed app can't flood History.
 */
export function dueDates(next: string, day: number, today: string, end: string | null = null, cap = 12): { due: string[]; next: string } {
  const due: string[] = [];
  let d = next;
  while (d <= today && (!end || d <= end) && due.length < cap) {
    due.push(d);
    d = nextAfter(d, day);
  }
  return { due, next: d };
}

/** "Every month on the 25th" / "… on the last day" */
export function ruleLabel(day: number): string {
  if (day >= 31) return 'Every month on the last day';
  const s = day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th';
  return `Every month on the ${day}${s}`;
}

/** Monthly totals for the Recurring screen header. */
export function monthlyTotals(items: { type: string; amount: number; paused: number }[]): { inflow: number; outflow: number } {
  let inflow = 0;
  let outflow = 0;
  for (const x of items) {
    if (x.paused) continue;
    if (x.type === 'income') inflow += x.amount;
    else outflow += x.amount;
  }
  return { inflow, outflow };
}
