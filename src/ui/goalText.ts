import { MASK } from './privacy';
import { formatMoney } from '../lib/money';
import { monthLabel } from '../lib/dates';
import type { GoalView } from '../services/goals';

/** "Save RM 567/month to reach it by December 2027", "Reached · RM 3,500 saved", "RM 800 to go" */
export function goalLine(g: GoalView, hidden: boolean): string {
  const m = (c: number) => (hidden ? MASK : formatMoney(c));
  const p = g.progress;
  if (p.reached) return `Reached · ${m(p.saved)} saved`;
  if (p.late) return `Target date passed · ${m(p.left)} to go`;
  if (p.perMonth && g.target_date) return `Save ${m(p.perMonth)}/month to reach it by ${monthLabel(g.target_date.slice(0, 7))}`;
  return `${m(p.left)} to go`;
}
