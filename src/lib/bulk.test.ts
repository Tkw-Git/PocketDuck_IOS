import { describe, expect, it } from 'vitest';
import { bulkMessage, planBulk, type BulkTxn } from './bulk';

const txns: BulkTxn[] = [
  { id: 'a', type: 'expense', to_account_id: null, merchant_key: '99 speedmart' },
  { id: 'b', type: 'expense', to_account_id: null, merchant_key: '99 speedmart' },
  { id: 'c', type: 'expense', to_account_id: null, merchant_key: '' },
  { id: 'd', type: 'income', to_account_id: null, merchant_key: 'employer' },
  { id: 'e', type: 'transfer', to_account_id: 'tng', merchant_key: 'top up' },
];

describe('bulk edit rules', () => {
  it('category applies to the same kind only and teaches each merchant once', () => {
    const p = planBulk(txns, { kind: 'category', categoryId: 'groceries', categoryKind: 'expense' });
    expect(p.ids).toEqual(['a', 'b', 'c']);
    expect(p.skipped).toBe(2); // income + transfer
    expect(p.learn).toEqual([{ key: '99 speedmart', categoryId: 'groceries' }]);
  });
  it('income category only touches income', () => {
    const p = planBulk(txns, { kind: 'category', categoryId: 'salary', categoryKind: 'income' });
    expect(p.ids).toEqual(['d']);
    expect(p.skipped).toBe(4);
  });
  it('account skips a transfer that would point at itself', () => {
    const p = planBulk(txns, { kind: 'account', accountId: 'tng' });
    expect(p.ids).toEqual(['a', 'b', 'c', 'd']);
    expect(p.skipped).toBe(1);
    expect(planBulk(txns, { kind: 'account', accountId: 'maybank' }).skipped).toBe(0);
  });
  it('date applies to everything', () => {
    expect(planBulk(txns, { kind: 'date', date: '2026-11-20' }).ids).toHaveLength(5);
  });
  it('skips balance adjustments, trade rows and split rows', () => {
    const locked: BulkTxn[] = [
      ...txns,
      { id: 'f', type: 'adjust', to_account_id: null, merchant_key: '' },
      { id: 'g', type: 'expense', to_account_id: null, merchant_key: '', source: 'investment' },
      { id: 'h', type: 'expense', to_account_id: null, merchant_key: '', split_id: 's1' },
    ];
    expect(planBulk(locked, { kind: 'account', accountId: 'maybank' })).toMatchObject({ ids: ['a', 'b', 'c', 'd', 'e'], skipped: 3 });
    expect(planBulk(locked, { kind: 'date', date: '2026-11-20' })).toMatchObject({ ids: ['a', 'b', 'c', 'd', 'e'], skipped: 3 });
    expect(planBulk(locked, { kind: 'category', categoryId: 'x', categoryKind: 'expense' }).ids).toEqual(['a', 'b', 'c']);
  });
  it('builds the toast text', () => {
    expect(bulkMessage(3, 0, 'moved to Groceries')).toBe('3 moved to Groceries');
    expect(bulkMessage(3, 2, 'moved to Groceries')).toBe('3 moved to Groceries · 2 skipped');
    expect(bulkMessage(0, 2, 'moved')).toBe('Nothing changed · 2 skipped');
  });
});
