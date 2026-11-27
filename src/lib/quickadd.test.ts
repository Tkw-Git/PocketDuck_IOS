import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from './quickadd';
import { DEFAULT_CATEGORIES } from '../db/schema';

const categories = DEFAULT_CATEGORIES.map(([id, , kind]) => ({ id, kind }));
const memory = new Map([['speedmart', 'groceries']]);
const opts = { categories, memory, today: '2026-11-24' };
const q = (s: string) => parseQuickAdd(s, opts);

describe('quick-add text', () => {
  it('reads "lunch 12.50"', () => {
    expect(q('lunch 12.50')).toEqual({ type: 'expense', amount: 1250, merchant: 'Lunch', categoryId: 'food', categoryFrom: 'keyword', date: '2026-11-24' });
  });
  it('takes the last number as the amount', () => {
    const d = q('99 speedmart 23.40')!;
    expect(d.amount).toBe(2340);
    expect(d.merchant).toBe('99 Speedmart');
  });
  it('uses merchant memory before keywords', () => {
    expect(q('99 speedmart 23.40')!.categoryId).toBe('groceries');
    expect(q('99 speedmart 23.40')!.categoryFrom).toBe('memory');
  });
  it('knows common Malaysian words', () => {
    expect(q('grab 15')!.categoryId).toBe('ehailing');
    expect(q('minyak 50')!.categoryId).toBe('petrol');
    expect(q('makan 9')!.categoryId).toBe('food');
    expect(q('tnb 120')!.categoryId).toBe('bills');
  });
  it('makes salary and "+" lines income', () => {
    expect(q('salary 3500')).toMatchObject({ type: 'income', amount: 350000, categoryId: 'salary' });
    expect(q('gaji 3,500')).toMatchObject({ type: 'income', amount: 350000 });
    expect(q('+50 duit kawan')).toMatchObject({ type: 'income', amount: 5000, categoryId: null });
  });
  it('handles yesterday, RM and comma decimals', () => {
    expect(q('coffee 6 yesterday')).toMatchObject({ amount: 600, date: '2026-11-23', merchant: 'Coffee' });
    expect(q('kopi semalam 4,50')).toMatchObject({ amount: 450, date: '2026-11-23' });
    expect(q('table 3 dinner RM 45')).toMatchObject({ amount: 4500, merchant: 'Table 3 Dinner' });
  });
  it('leaves unknown words uncategorised and rejects lines with no amount', () => {
    expect(q('how 10')).toMatchObject({ amount: 1000, merchant: 'How', categoryId: null, categoryFrom: null });
    expect(q('1000')).toMatchObject({ amount: 100000, merchant: '' });
    expect(q('lunch')).toBeNull();
    expect(q('')).toBeNull();
  });
});
