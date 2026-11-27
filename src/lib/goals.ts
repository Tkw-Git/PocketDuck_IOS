// Savings goals (pure, unit-tested). Money in sen.
import { daysBetween } from './dates';

export interface GoalProgress {
  saved: number;
  target: number;
  pct: number; // 0..1 (capped at 1)
  left: number; // sen still to save (0 when reached)
  reached: boolean;
  /** Sen to save per month to hit the target date; null without a date or once reached. */
  perMonth: number | null;
  /** The target date has passed and it isn't reached. */
  late: boolean;
}

/** Whole months from `today` to `date`, at least 1 (a goal due this month still needs one month's saving). */
export function monthsUntil(today: string, date: string): number {
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = date.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  return Math.max(1, months);
}

export function goalProgress(saved: number, target: number, targetDate: string | null, today: string): GoalProgress {
  const s = Math.max(0, saved);
  const left = Math.max(0, target - s);
  const reached = target > 0 && s >= target;
  const late = !!targetDate && !reached && daysBetween(today, targetDate) < 0;
  return {
    saved: s,
    target,
    pct: target > 0 ? Math.min(1, s / target) : 0,
    left,
    reached,
    perMonth: targetDate && !reached && !late ? Math.ceil(left / monthsUntil(today, targetDate)) : null,
    late,
  };
}

/** The goal Home shows: active, not reached, nearest target date first (then the most progressed). */
export function pickHomeGoal<T extends { status: string; target_date: string | null; progress: GoalProgress }>(goals: T[]): T | null {
  const open = goals.filter((g) => g.status === 'active' && !g.progress.reached);
  open.sort((a, b) => {
    if (a.target_date && b.target_date) return a.target_date.localeCompare(b.target_date);
    if (a.target_date) return -1;
    if (b.target_date) return 1;
    return b.progress.pct - a.progress.pct;
  });
  return open[0] ?? null;
}
