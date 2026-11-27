import { describe, expect, it } from 'vitest';
import { EVERYONE, planReceiptSplit } from './receiptAssign';
import { ME } from './split';

const items = [
  { id: 'a', name: 'Beer', qty: 1, amount: 6500 },
  { id: 'b', name: 'Fries', qty: 1, amount: 2450 },
  { id: 'c', name: 'Pizza', qty: 1, amount: 2295 },
];

describe('planReceiptSplit', () => {
  it('needs no split when nobody else was added', () => {
    expect(planReceiptSplit(items, {}, 11245).needed).toBe(false);
    expect(planReceiptSplit(items, { a: [ME], c: [EVERYONE] }, 11245).needed).toBe(false);
  });

  it('gives unpicked items to me and resolves Everyone', () => {
    const p = planReceiptSplit(items, { a: ['tan'], c: [EVERYONE] }, 11245);
    expect(p.needed).toBe(true);
    expect(p.people).toEqual([ME, 'tan']);
    expect(p.assign).toEqual({ a: ['tan'], b: [ME], c: [ME, 'tan'] });
    expect(p.itemsByPerson).toEqual({ tan: ['Beer', 'Pizza'], [ME]: ['Fries', 'Pizza'] });
    expect(p.result?.error).toBeNull();
    // Item subtotals: me 2450 + 1147.5, tan 6500 + 1147.5 of 11245, no extra charges.
    const shares = p.result!.shares;
    expect(shares[ME] + shares.tan).toBe(11245);
    expect(shares.tan).toBe(7647);
  });

  it('spreads service charge and SST by item share', () => {
    // Bill total includes 10% service + 6% SST on top of 112.45.
    const total = Math.round(11245 * 1.16);
    const p = planReceiptSplit(items, { a: ['tan'], b: ['tan'], c: ['tan'] }, total);
    expect(p.result!.shares).toEqual({ tan: total });
  });
});
