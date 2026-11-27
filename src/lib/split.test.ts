import { describe, expect, it } from 'vitest';
import { allocate, computeSplit, ME, netFor, recordsFor, spread } from './split';

const sum = (o: Record<string, number>) => Object.values(o).reduce((s, v) => s + v, 0);

describe('split: equal', () => {
  it('splits RM120 four ways', () => {
    const r = computeSplit({ total: 12000, mode: 'equal', people: [ME, 'ali', 'mei', 'raj'], payer: ME });
    expect(r).toEqual({ shares: { me: 3000, ali: 3000, mei: 3000, raj: 3000 }, unassigned: 0, error: null });
  });
  it('gives the leftover sen to the payer, and the shares always add up to the bill', () => {
    const r = computeSplit({ total: 10000, mode: 'equal', people: [ME, 'ali', 'mei'], payer: ME });
    expect(r.shares).toEqual({ me: 3334, ali: 3333, mei: 3333 });
    const s = computeSplit({ total: 10001, mode: 'equal', people: [ME, 'ali', 'mei'], payer: 'ali' });
    expect(s.shares.ali).toBe(3335);
    expect(sum(s.shares)).toBe(10001);
  });
  it('needs two people and a positive bill', () => {
    expect(computeSplit({ total: 5000, mode: 'equal', people: [ME], payer: ME }).error).toMatch(/one more person/);
    expect(computeSplit({ total: 0, mode: 'equal', people: [ME, 'ali'], payer: ME }).error).toMatch(/above RM 0/);
  });
});

describe('split: by item (service charge, SST and discount shared by item subtotal)', () => {
  // Nasi kandar: items 20.30, SC 10% 2.03, SST 6% 1.22 -> total 23.55
  const items = [
    { id: 'a', name: 'Nasi Kandar Ayam', amount: 1250 },
    { id: 'b', name: 'Teh Tarik x2', amount: 600 },
    { id: 'c', name: 'Roti Canai', amount: 180 },
  ];
  it('shares extras in proportion and shared items equally', () => {
    const r = computeSplit({ total: 2355, mode: 'item', people: [ME, 'ali'], payer: ME, items, assign: { a: [ME], b: [ME, 'ali'], c: ['ali'] } });
    // me: 12.50 + 3.00 = 15.50 of 20.30 -> 17.98...; ali: 4.80 of 20.30 -> 5.56...; the leftover sen goes to the payer (me)
    expect(r.error).toBeNull();
    expect(r.shares).toEqual({ me: 1799, ali: 556 });
    expect(sum(r.shares)).toBe(2355);
  });
  it('shows what is still unassigned in bill terms and refuses to save', () => {
    const r = computeSplit({ total: 2355, mode: 'item', people: [ME, 'ali'], payer: ME, items, assign: { a: [ME] } });
    expect(r.error).toMatch(/every item/);
    expect(r.unassigned).toBe(Math.round((2355 * 780) / 2030));
  });
  it('handles a discount (total below the items)', () => {
    const r = computeSplit({ total: 1800, mode: 'item', people: [ME, 'ali'], payer: ME, items: [{ id: 'x', name: 'A', amount: 1000 }, { id: 'y', name: 'B', amount: 1000 }], assign: { x: [ME], y: ['ali'] } });
    expect(r.shares).toEqual({ me: 900, ali: 900 });
  });
});

describe('split: by amount', () => {
  it('must add up to the bill', () => {
    expect(computeSplit({ total: 5000, mode: 'amount', people: [ME, 'ali'], payer: ME, amounts: { me: 2000, ali: 3000 } }).error).toBeNull();
    expect(computeSplit({ total: 5000, mode: 'amount', people: [ME, 'ali'], payer: ME, amounts: { me: 2000, ali: 2000 } })).toMatchObject({ unassigned: 1000, error: 'Give every sen of the bill to someone.' });
    expect(computeSplit({ total: 5000, mode: 'amount', people: [ME, 'ali'], payer: ME, amounts: { me: 4000, ali: 2000 } }).error).toMatch(/more than the bill/);
  });
});

describe('records for a split', () => {
  it('I paid RM120, my share RM30: expense 30, lend 90, three friends owe me 30 each', () => {
    expect(recordsFor(12000, { me: 3000, ali: 3000, mei: 3000, raj: 3000 }, ME)).toEqual({
      myExpense: 3000,
      lend: 9000,
      borrow: 0,
      debts: [
        { person: 'ali', direction: 'owed_to_me', amount: 3000 },
        { person: 'mei', direction: 'owed_to_me', amount: 3000 },
        { person: 'raj', direction: 'owed_to_me', amount: 3000 },
      ],
    });
  });
  it('Ali paid: my share is spending funded by a debt I owe Ali; the account does not move', () => {
    const r = recordsFor(12000, { me: 3000, ali: 3000, mei: 6000 }, 'ali');
    expect(r).toEqual({ myExpense: 3000, lend: 0, borrow: 3000, debts: [{ person: 'ali', direction: 'i_owe', amount: 3000 }] });
  });
  it('I paid for others only (nothing for me): no expense, all of it lent', () => {
    expect(recordsFor(5000, { ali: 5000 }, ME)).toMatchObject({ myExpense: 0, lend: 5000 });
  });
});

describe('settle up', () => {
  const debts = [
    { id: 'new', amount: 2000, settled: 0, date: '2026-11-24', created_at: 'b' },
    { id: 'old', amount: 3120, settled: 0, date: '2026-11-10', created_at: 'a' },
  ];
  it('pays the oldest first and allows part payments', () => {
    expect(allocate(debts, 4000)).toEqual({ parts: [{ id: 'old', amount: 3120, closes: true }, { id: 'new', amount: 880, closes: false }], left: 0 });
    expect(allocate(debts, 6000).left).toBe(880);
  });
  it('nets owed-to-me against I-owe for one person', () => {
    expect(netFor([{ direction: 'owed_to_me', amount: 3120, settled: 1000 }, { direction: 'i_owe', amount: 1500, settled: 0 }])).toBe(620);
  });
  it('spread ignores zero weights', () => {
    expect(spread(1000, { me: 0, ali: 1 }, ME)).toEqual({ ali: 1000 });
  });
});
