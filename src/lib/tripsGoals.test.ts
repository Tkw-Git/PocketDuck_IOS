import { describe, expect, it } from 'vitest';
import { effectiveRate, formatForeign, keypadToMinor, rateLabel, shareLabel, summariseTrip, toRm, tripOn, tripReport, tripStatus } from './trips';
import { goalProgress, monthsUntil, pickHomeGoal } from './goals';

describe('trips: money', () => {
  it('turns keypad amounts into the currency minor units (yen has no cents)', () => {
    expect(keypadToMinor(120000, 'JPY')).toBe(1200); // typed 1200 -> ¥1,200
    expect(keypadToMinor(35050, 'THB')).toBe(35050); // ฿350.50
  });
  it('converts to RM at the trip rate', () => {
    expect(toRm(1200, 'JPY', 0.0301)).toBe(3612); // ¥1,200 -> RM 36.12
    expect(toRm(35050, 'THB', 0.1295)).toBe(4539); // ฿350.50 -> RM 45.39
    expect(toRm(1000, 'MYR', 1)).toBe(1000);
  });
  it('formats and labels', () => {
    expect(formatForeign(41300, 'JPY')).toBe('¥41,300');
    expect(formatForeign(35050, 'THB')).toBe('฿350.50');
    expect(rateLabel('JPY', 0.0301)).toBe('1 JPY = RM 0.0301');
    expect(rateLabel('SGD', 3.4567)).toBe('1 SGD = RM 3.457');
  });
});

describe('trips: dates', () => {
  const japan = { id: 'j', name: 'Japan', start_date: '2026-11-20', end_date: '2026-11-26' };
  const osaka = { id: 'o', name: 'Osaka day', start_date: '2026-11-23', end_date: '2026-11-23' };
  it('finds the trip a date falls in (shortest wins)', () => {
    expect(tripOn([japan, osaka], '2026-11-22')?.id).toBe('j');
    expect(tripOn([japan, osaka], '2026-11-23')?.id).toBe('o');
    expect(tripOn([japan], '2026-11-27')).toBeNull();
  });
  it('says where you are in the trip', () => {
    expect(tripStatus(japan, '2026-11-22')).toEqual({ phase: 'now', label: 'Day 3 of 7' });
    expect(tripStatus(japan, '2026-11-15')).toEqual({ phase: 'upcoming', label: 'Starts in 5 days' });
    expect(tripStatus(japan, '2026-12-01')).toEqual({ phase: 'past', label: '7 days' });
  });
  it('summarises spending by category and day, per day so far and against the budget', () => {
    const t = { ...japan, currency: 'JPY', budget: 300000 };
    const s = summariseTrip(
      t,
      [
        { amount: 3612, orig_amount: 1200, orig_currency: 'JPY', category_id: 'food', date: '2026-11-20' },
        { amount: 10000, orig_amount: null, orig_currency: null, category_id: 'transport', date: '2026-11-21' },
        { amount: 2000, orig_amount: 664, orig_currency: 'JPY', category_id: 'food', date: '2026-11-21' },
      ],
      '2026-11-22',
    );
    expect(s.rm).toBe(15612);
    expect(s.foreign).toBe(1864);
    expect(s.perDay).toBe(5204); // 3 days so far
    expect(s.byCategory).toEqual([{ key: 'transport', rm: 10000 }, { key: 'food', rm: 5612 }]);
    expect(s.byDay.map((d) => d.date)).toEqual(['2026-11-20', '2026-11-21']);
    expect(s.budgetUsed).toBeCloseTo(15612 / 300000);
  });
});

describe('trips: report', () => {
  const t = { id: 'j', name: 'Japan', start_date: '2026-11-20', end_date: '2026-11-24', currency: 'JPY', budget: null };
  const txns = [
    { id: 'a', amount: 3612, orig_amount: 1200, orig_currency: 'JPY', category_id: 'food', date: '2026-11-20' },
    { id: 'b', amount: 10000, orig_amount: null, orig_currency: null, category_id: 'transport', date: '2026-11-21' },
    { id: 'c', amount: 2000, orig_amount: 664, orig_currency: 'JPY', category_id: 'food', date: '2026-11-21' },
    { id: 'd', amount: 40, orig_amount: 100, orig_currency: 'THB', category_id: null, date: '2026-11-23' },
  ];
  const r = tripReport(t, txns, '2026-11-23', 2);

  it('totals, counts and shares by category', () => {
    expect(r.summary.rm).toBe(15652);
    expect(r.count).toBe(4);
    expect(r.byCategory.map((c) => [c.key, c.rm, c.count])).toEqual([
      ['transport', 10000, 1],
      ['food', 5612, 2],
      [null, 40, 1],
    ]);
    expect(r.byCategory.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1);
    expect(shareLabel(r.byCategory[0].share)).toBe('64%');
    expect(shareLabel(r.byCategory[2].share)).toBe('<1%');
    expect(shareLabel(0)).toBe('0%');
  });

  it('lists every trip date, marks days after today, and finds the busiest and no-spend days', () => {
    expect(r.days.map((d) => [d.date, d.day, d.rm, d.future])).toEqual([
      ['2026-11-20', 1, 3612, false],
      ['2026-11-21', 2, 12000, false],
      ['2026-11-22', 3, 0, false],
      ['2026-11-23', 4, 40, false],
      ['2026-11-24', 5, 0, true],
    ]);
    expect(r.busiest).toEqual({ date: '2026-11-21', day: 2, rm: 12000 });
    expect(r.noSpendDays).toBe(1); // the 22nd; the 24th hasn't happened yet
  });

  it('keeps the biggest records and groups by the currency paid in', () => {
    expect(r.biggest.map((x) => x.id)).toEqual(['b', 'a']);
    expect(r.currencies).toEqual([
      { code: 'MYR', foreign: 10000, rm: 10000, count: 1 },
      { code: 'JPY', foreign: 1864, rm: 5612, count: 2 },
      { code: 'THB', foreign: 100, rm: 40, count: 1 },
    ]);
    expect(effectiveRate(1864, 'JPY', 5612)).toBeCloseTo(0.030107, 5);
    expect(effectiveRate(0, 'JPY', 0)).toBeNull();
  });

  it('keeps records dated outside the trip (picked by hand) out of the days but in the total', () => {
    const hotel = { id: 'h', amount: 50000, orig_amount: null, orig_currency: null, category_id: null, date: '2026-10-01' };
    const withHotel = tripReport(t, [...txns, hotel], '2026-11-23');
    expect(r.outside).toEqual({ rm: 0, count: 0 });
    expect(withHotel.outside).toEqual({ rm: 50000, count: 1 });
    expect(withHotel.summary.rm).toBe(15652 + 50000);
    expect(withHotel.days.reduce((s, d) => s + d.rm, 0) + withHotel.outside.rm).toBe(withHotel.summary.rm);
    expect(withHotel.summary.perDay).toBe(r.summary.perDay); // the daily pace ignores the pre-booked hotel
    expect(withHotel.summary.outside).toEqual({ rm: 50000, count: 1 });
    expect(withHotel.summary.byDay.map((d) => d.date)).toEqual(r.summary.byDay.map((d) => d.date)); // not a day of the trip
  });

  it('handles a trip with no spending', () => {
    const empty = tripReport(t, [], '2026-11-19');
    expect(empty.busiest).toBeNull();
    expect(empty.noSpendDays).toBe(0);
    expect(empty.days.every((d) => d.future)).toBe(true);
    expect(empty.currencies).toEqual([]);
  });
});

describe('savings goals', () => {
  it('counts months to the target date', () => {
    expect(monthsUntil('2026-11-24', '2027-12-31')).toBe(13);
    expect(monthsUntil('2026-11-24', '2026-11-30')).toBe(1);
    expect(monthsUntil('2026-11-24', '2027-01-10')).toBe(1);
  });
  it('works out progress and the monthly amount needed', () => {
    const g = goalProgress(320000, 1000000, '2027-12-24', '2026-11-24'); // RM 3,200 of RM 10,000, 13 months
    expect(g.pct).toBeCloseTo(0.32);
    expect(g.left).toBe(680000);
    expect(g.perMonth).toBe(Math.ceil(680000 / 13));
    expect(g.reached).toBe(false);
  });
  it('handles reached, late and no-date goals', () => {
    expect(goalProgress(1200, 1000, '2027-01-01', '2026-11-24')).toMatchObject({ reached: true, pct: 1, left: 0, perMonth: null });
    expect(goalProgress(100, 1000, '2026-10-01', '2026-11-24')).toMatchObject({ late: true, perMonth: null });
    expect(goalProgress(-50, 1000, null, '2026-11-24')).toMatchObject({ saved: 0, perMonth: null });
  });
  it('Home shows the nearest-dated open goal', () => {
    const mk = (id: string, target_date: string | null, pct: number, reached = false, status = 'active') => ({ id, status, target_date, progress: { pct, reached } as never });
    expect(pickHomeGoal([mk('a', null, 0.9), mk('b', '2027-06-01', 0.1), mk('c', '2027-01-01', 0.2)])?.id).toBe('c');
    expect(pickHomeGoal([mk('a', null, 0.2), mk('b', null, 0.7)])?.id).toBe('b');
    expect(pickHomeGoal([mk('a', '2027-01-01', 1, true), mk('b', null, 0, false, 'done')])).toBeNull();
  });
});
