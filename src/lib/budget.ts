import type { Cents } from './money';
import { daysInMonth } from './dates';

export type PaceStatus = 'under' | 'on_pace' | 'over_pace' | 'over_budget';

export interface Pace {
  spent: Cents;
  budget: Cents;
  ratio: number; // spent / budget
  expectedRatio: number; // share of month elapsed
  status: PaceStatus;
  remaining: Cents;
  daysLeft: number;
  perDayLeft: Cents; // how much can be spent per remaining day
}

/**
 * Budget pacing: compares the share of budget spent with the share of month elapsed.
 * `dayOfMonth` is 1-based (today's day when month is current, or the last day for past months).
 */
export function budgetPace(spent: Cents, budget: Cents, month: string, dayOfMonth: number): Pace {
  const dim = daysInMonth(month);
  const day = Math.min(Math.max(dayOfMonth, 1), dim);
  const expectedRatio = day / dim;
  const ratio = budget > 0 ? spent / budget : spent > 0 ? Infinity : 0;
  const daysLeft = dim - day;
  const remaining = budget - spent;
  let status: PaceStatus;
  if (spent > budget) status = 'over_budget';
  else if (ratio > expectedRatio + 0.1) status = 'over_pace';
  else if (ratio >= expectedRatio - 0.1) status = 'on_pace';
  else status = 'under';
  const perDayLeft = daysLeft > 0 ? Math.max(0, Math.floor(remaining / (daysLeft + 1))) : Math.max(0, remaining);
  return { spent, budget, ratio, expectedRatio, status, remaining, daysLeft, perDayLeft };
}

export function paceLabel(p: Pace): string {
  switch (p.status) {
    case 'over_budget':
      return 'Over budget';
    case 'over_pace':
      return `Spending fast · ${p.daysLeft} days left`;
    case 'on_pace':
      return `On pace · ${p.daysLeft} days left`;
    default:
      return `Under pace · ${p.daysLeft} days left`;
  }
}
