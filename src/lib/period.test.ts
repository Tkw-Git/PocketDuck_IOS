import { describe, expect, it } from 'vitest';
import { isThisMonth, monthPeriod, periodBounds, periodLabel, presets, rangePeriod, samePeriod, shiftPeriod } from './period';

const T = '2026-11-26'; // a Thursday

describe('period', () => {
  it('bounds a month, including a leap February', () => {
    expect(periodBounds(monthPeriod('2028-02'))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodBounds(monthPeriod('2026-11'))).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodBounds(rangePeriod('2026-11-09', '2026-11-03'))).toEqual({ from: '2026-11-03', to: '2026-11-09' });
  });

  it('labels months and ranges', () => {
    expect(periodLabel(monthPeriod('2026-11'), T)).toBe('November 2026');
    expect(periodLabel(rangePeriod(T, T), T)).toBe('Today');
    expect(periodLabel(rangePeriod('2026-11-24', '2026-11-24'), T)).toBe('24 Nov 2026');
    expect(periodLabel(rangePeriod('2026-11-03', '2026-11-09'), T)).toBe('3 – 9 Nov 2026');
    expect(periodLabel(rangePeriod('2026-10-28', '2026-11-03'), T)).toBe('28 Oct – 3 Nov 2026');
    expect(periodLabel(rangePeriod('2025-12-28', '2026-01-03'), T)).toBe('28 Dec 2025 – 3 Jan 2026');
  });

  it('shifts a month by a month and a range by its length', () => {
    expect(shiftPeriod(monthPeriod('2026-01'), -1)).toEqual(monthPeriod('2025-12'));
    expect(shiftPeriod(rangePeriod('2026-11-03', '2026-11-09'), 1)).toEqual(rangePeriod('2026-11-10', '2026-11-16'));
    expect(shiftPeriod(rangePeriod(T, T), -1)).toEqual(rangePeriod('2026-11-25', '2026-11-25'));
  });

  it('builds presets from today', () => {
    const p = Object.fromEntries(presets(T).map((x) => [x.key, x.period]));
    expect(p['this-month']).toEqual(monthPeriod('2026-11'));
    expect(p['last-month']).toEqual(monthPeriod('2026-10'));
    expect(p['this-week']).toEqual(rangePeriod('2026-11-23', T));
    expect(p['last-30']).toEqual(rangePeriod('2026-10-28', T));
    expect(isThisMonth(p['this-month'], T)).toBe(true);
    expect(samePeriod(p['today'], rangePeriod(T, T))).toBe(true);
    expect(samePeriod(p['this-month'], rangePeriod('2026-11-01', '2026-11-30'))).toBe(false);
  });
});
