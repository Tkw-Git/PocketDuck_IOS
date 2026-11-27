import { describe, expect, it } from 'vitest';
import { dateInMonth, dueDates, monthlyTotals, nextAfter, ruleLabel } from './recurring';

describe('repeating records', () => {
  it('uses the month’s last day when the repeat day is past it', () => {
    expect(dateInMonth('2026-02', 31)).toBe('2026-02-28');
    expect(dateInMonth('2028-02', 30)).toBe('2028-02-29');
    expect(dateInMonth('2026-11', 25)).toBe('2026-11-25');
  });
  it('finds the next date after a given one', () => {
    expect(nextAfter('2026-11-25', 25)).toBe('2026-12-25');
    expect(nextAfter('2026-11-24', 25)).toBe('2026-11-25');
    expect(nextAfter('2026-12-31', 31)).toBe('2027-01-31');
    expect(nextAfter('2027-01-31', 31)).toBe('2027-02-28');
    expect(nextAfter('2027-02-28', 31)).toBe('2027-03-31'); // day 31 comes back after a short month
  });
  it('lists every missed payday since the app was last opened, oldest first', () => {
    expect(dueDates('2026-09-25', 25, '2026-11-25')).toEqual({ due: ['2026-09-25', '2026-10-25', '2026-11-25'], next: '2026-12-25' });
    expect(dueDates('2026-12-25', 25, '2026-11-25')).toEqual({ due: [], next: '2026-12-25' });
  });
  it('stops at the end date and at the cap', () => {
    expect(dueDates('2026-09-25', 25, '2026-11-25', '2026-10-31')).toEqual({ due: ['2026-09-25', '2026-10-25'], next: '2026-11-25' });
    expect(dueDates('2020-01-01', 1, '2026-11-25', null, 3).due).toHaveLength(3);
  });
  it('words the rule and totals a month', () => {
    expect(ruleLabel(25)).toBe('Every month on the 25th');
    expect(ruleLabel(1)).toBe('Every month on the 1st');
    expect(ruleLabel(22)).toBe('Every month on the 22nd');
    expect(ruleLabel(11)).toBe('Every month on the 11th');
    expect(ruleLabel(31)).toBe('Every month on the last day');
    expect(monthlyTotals([{ type: 'income', amount: 350000, paused: 0 }, { type: 'expense', amount: 120000, paused: 0 }, { type: 'expense', amount: 5000, paused: 1 }])).toEqual({ inflow: 350000, outflow: 120000 });
  });
});
