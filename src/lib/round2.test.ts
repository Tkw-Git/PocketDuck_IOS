// Regression tests for R&D's re-test after fix round 1 (NEW-1, OBS-1).
import { describe, expect, it } from 'vitest';
import { todayLine, uninvestedCash } from './networth';

describe('NEW-1: Home "today" % uses investments, not net worth', () => {
  it('negative net worth no longer gives an absurd %', () => {
    // R&D case: +RM 345.82 today on priced investments now worth RM 7,311.98 (net worth −RM 6,089.52).
    const t = todayLine(34582, 731198)!;
    expect(t.cents).toBe(34582);
    expect(t.pct).toBeCloseTo(34582 / (731198 - 34582), 10);
    expect(Math.round(t.pct! * 10000) / 100).toBe(4.96);
  });
  it('no change: no line; nothing to compare with: no %', () => {
    expect(todayLine(0, 731198)).toBeNull();
    expect(todayLine(500, 500)).toEqual({ cents: 500, pct: null });
  });
});

describe('OBS-1: uninvested cash in investment accounts is its own line', () => {
  const acc = (type: string, cash: number, include = 1) => ({ account: { type, include_in_networth: include }, cash });
  it('lists investment accounts with cash, skips others', () => {
    const list = [acc('investment', 42810), acc('investment', 0), acc('bank', 5000), acc('investment', 100, 0)];
    expect(uninvestedCash(list)).toEqual([acc('investment', 42810)]);
  });
});
