import { describe, expect, it } from 'vitest';
import { formatMoney, parseAmount, toCents } from './money';
import { addMonths, daysInMonth, normaliseDate } from './dates';
import { merchantKey } from './merchant';
import { budgetPace } from './budget';
import { accrueSimple, fillDaily, marketValue, positionFromTrades } from './networth';
import { checkReceipt, draftsFromExtract, findDuplicate, normaliseExtract, parseModelJson } from './ocr';
import { toCsv } from './csv';

describe('money', () => {
  it('converts and formats', () => {
    expect(toCents(12.345)).toBe(1235);
    expect(toCents('RM1,200.50')).toBe(120050);
    expect(formatMoney(123450)).toBe('RM 1,234.50');
    expect(formatMoney(-500)).toBe('-RM 5.00');
    expect(formatMoney(500, 'MYR', { sign: true })).toBe('+RM 5.00');
  });
  it('parses keypad input', () => {
    expect(parseAmount('12.5')).toBe(1250);
    expect(parseAmount('RM 3')).toBe(300);
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('0')).toBeNull();
  });
});

describe('dates', () => {
  it('normalises common formats', () => {
    expect(normaliseDate('24/11/2026')).toBe('2026-11-24');
    expect(normaliseDate('2026-11-24T10:00')).toBe('2026-11-24');
    expect(normaliseDate('5 Nov 2026')).toBe('2026-11-05');
    expect(normaliseDate('31/02/2026')).toBeNull();
    expect(normaliseDate('hello')).toBeNull();
  });
  it('does month maths', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
});

describe('merchantKey', () => {
  it('normalises noisy merchant names', () => {
    expect(merchantKey('GRAB*FOOD 8812 KL')).toBe('grab food');
    expect(merchantKey('Grab Food')).toBe('grab food');
    expect(merchantKey('MYDIN MALL SDN BHD')).toBe('mydin mall');
    expect(merchantKey('')).toBe('');
  });
});

describe('budgetPace', () => {
  it('flags pace correctly', () => {
    expect(budgetPace(5000, 10000, '2026-11', 15).status).toBe('on_pace');
    expect(budgetPace(9000, 10000, '2026-11', 10).status).toBe('over_pace');
    expect(budgetPace(1000, 10000, '2026-11', 20).status).toBe('under');
    expect(budgetPace(11000, 10000, '2026-11', 20).status).toBe('over_budget');
    expect(budgetPace(5000, 10000, '2026-11', 30).daysLeft).toBe(0);
  });
});

describe('networth', () => {
  it('computes average cost, realised P/L and cash effect', () => {
    const p = positionFromTrades([
      { kind: 'buy', qty: 100, price: 10, fee: 0, fxRate: 1, tradeDate: '2026-01-01' },
      { kind: 'buy', qty: 100, price: 12, fee: 0, fxRate: 1, tradeDate: '2026-02-01' },
      { kind: 'sell', qty: 50, price: 15, fee: 0, fxRate: 1, tradeDate: '2026-03-01' },
      { kind: 'dividend', qty: 0, price: 20, fee: 0, fxRate: 1, tradeDate: '2026-04-01' },
    ]);
    expect(p.qty).toBe(150);
    expect(p.avgCost).toBeCloseTo(11);
    expect(p.costBasis).toBe(165000);
    expect(p.realised).toBe(20000); // 50 * (15 - 11)
    expect(p.dividends).toBe(2000);
    expect(p.cashEffect).toBe(-220000 + 75000 + 2000);
  });
  it('opening trades do not move cash and FX converts to MYR', () => {
    const p = positionFromTrades([{ kind: 'opening', qty: 2, price: 500, fee: 1, fxRate: 4.5, tradeDate: '2026-01-01' }]);
    expect(p.cashEffect).toBe(0);
    expect(p.costBasis).toBe(Math.round(1001 * 4.5 * 100));
  });
  it('market value and FD accrual', () => {
    expect(marketValue(10, 4.56)).toBe(4560);
    expect(marketValue(10, null)).toBeNull();
    expect(accrueSimple(1000000, 3.65, '2026-01-01', '2027-01-01')).toBe(1036500);
    expect(accrueSimple(1000000, 3.65, '2026-01-01', '2027-01-01', '2026-07-01')).toBeLessThan(1036500);
  });
  it('fills snapshot gaps', () => {
    const out = fillDaily(
      [
        { date: '2026-11-01', assets: 100, liabilities: 0, net: 100 },
        { date: '2026-11-04', assets: 200, liabilities: 0, net: 200 },
      ],
      '2026-11-01',
      '2026-11-05',
    );
    expect(out.map((s) => s.net)).toEqual([100, 100, 100, 200, 200]);
  });
});

describe('ocr', () => {
  const cats = new Set(['food', 'transport']);
  it('parses fenced JSON and rejects junk', () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => parseModelJson('sorry, I cannot')).toThrow('not valid JSON');
  });
  it('validates a Malaysian receipt', () => {
    const r = normaliseExtract(
      {
        kind: 'receipt',
        merchant: 'RESTORAN ALI MAJU',
        date: '24/11/2026',
        items: [
          { name: 'Teh Ais', qty: 2, amount: 6 },
          { name: 'Nasi Lemak', qty: 1, amount: 8 },
        ],
        subtotal: 14,
        service_charge: 1.4,
        tax: 0.84,
        total: 16.25,
        category_id: 'bogus',
      },
      cats,
    );
    expect(r.kind).toBe('receipt');
    if (r.kind !== 'receipt') return;
    expect(r.category_id).toBeNull(); // invented id dropped
    expect(r.date).toBe('2026-11-24');
    expect(checkReceipt(r).ok).toBe(true);
    const [d] = draftsFromExtract(r, '2026-11-24', new Map([['restoran ali maju', 'food']]));
    expect(d.amount).toBe(1625);
    expect(d.categoryId).toBe('food');
    expect(d.merchant).toBe('Restoran Ali Maju');
  });
  it('turns a screenshot into many drafts and detects duplicates', () => {
    const e = normaliseExtract(
      {
        kind: 'screenshot',
        transactions: [
          { merchant: 'Grab', amount: -12.5, direction: 'out', date: '2026-11-23' },
          { merchant: 'Reload', amount: 50, direction: 'in', date: '2026-11-22' },
          { merchant: 'Balance', amount: null },
        ],
      },
      cats,
    );
    const drafts = draftsFromExtract(e, '2026-11-24', new Map());
    expect(drafts).toHaveLength(2);
    expect(drafts[0].amount).toBe(1250);
    expect(drafts[1].type).toBe('income');
    expect(findDuplicate(drafts[0], [{ id: 'x', amount: 1250, date: '2026-11-23', merchantKey: 'grab' }])).toBe('x');
    expect(findDuplicate(drafts[0], [{ id: 'x', amount: 1250, date: '2026-11-22', merchantKey: 'grab' }])).toBeNull();
  });
});

describe('csv', () => {
  it('escapes cells', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"']])).toBe('a,b\r\n"x,y","say ""hi"""\r\n');
  });
});
