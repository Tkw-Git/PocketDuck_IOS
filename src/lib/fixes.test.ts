// Regression tests for v1 fix round 1 (V1_FIX_PROMPT.md).
import { describe, expect, it } from 'vitest';
import { dayChangePct, positionFromTrades, showAsLiability, type TradeInput } from './networth';
import { dedupeResults, GOLD_SYMBOL, isGoldSymbol, LEGACY_GOLD_SYMBOL, resultKey, type SymbolResult } from './marketdata';
import { validateAmount, validateRate } from './money';
import { nestingError, type CatNode } from './categories';
import { friendlyAiError } from './aiErrors';

describe('W7: same-day trades replay in entry order', () => {
  const day = '2026-11-24';
  const buy: TradeInput = { kind: 'buy', qty: 100, price: 9.89, fee: 0, fxRate: 1, tradeDate: day, createdAt: '2026-11-24T03:40:00.000Z' };
  const sell: TradeInput = { kind: 'sell', qty: 40, price: 10.39, fee: 0, fxRate: 1, tradeDate: day, createdAt: '2026-11-24T03:41:00.000Z' };
  const div: TradeInput = { kind: 'dividend', qty: 0, price: 12.5, fee: 0, fxRate: 1, tradeDate: day, createdAt: '2026-11-24T03:42:00.000Z' };
  const expectFixed = (trades: TradeInput[]) => {
    const p = positionFromTrades(trades);
    expect(p.qty).toBe(60);
    expect(p.costBasis).toBe(59340); // RM 593.40
    expect(p.realised).toBe(2000); // (10.39 - 9.89) x 40 = RM 20.00
    expect(p.dividends).toBe(1250);
    expect(p.cashEffect).toBe(-98900 + 41560 + 1250);
  };

  it('buy -> sell -> dividend on one day (given newest first, like listTrades)', () => expectFixed([div, sell, buy]));
  it('same result in any input order', () => {
    expectFixed([sell, buy, div]);
    expectFixed([buy, sell, div]);
  });
  it('earlier dates still come first regardless of createdAt', () => {
    const p = positionFromTrades([
      { ...sell, tradeDate: '2026-11-25', createdAt: '2026-11-24T00:00:00.000Z' },
      { ...buy, createdAt: '2026-11-24T09:00:00.000Z' },
    ]);
    expect(p.qty).toBe(60);
  });
});

describe('EXTRA-1: gold id no longer collides with the NYSE ticker GOLD', () => {
  it('only the reserved id is gold', () => {
    expect(GOLD_SYMBOL).toBe('metal:XAU');
    expect(isGoldSymbol(GOLD_SYMBOL)).toBe(true);
    expect(isGoldSymbol(LEGACY_GOLD_SYMBOL)).toBe(false); // a stock called GOLD is priced as a stock
  });
  it('the reserved id passes the Worker symbol filter', () => {
    expect(/^[A-Za-z0-9.:=^-]{1,40}$/.test(GOLD_SYMBOL)).toBe(true);
  });
  it('search results are keyed by symbol + exchange and de-duplicated', () => {
    const r = (symbol: string, exchange: string | null): SymbolResult => ({ symbol, name: symbol, exchange, asset_class: 'stock', currency: null });
    const list = [{ ...r(GOLD_SYMBOL, 'Spot'), asset_class: 'gold' as const }, r('GOLD', 'NYSE'), r('GOLD', 'NYSE'), r('GOLD', 'LSE')];
    const out = dedupeResults(list);
    expect(out.map(resultKey)).toEqual(['metal:XAU|Spot', 'GOLD|NYSE', 'GOLD|LSE']);
    expect(new Set(out.map(resultKey)).size).toBe(out.length);
  });
});

describe('A8: account amount validation', () => {
  it('rejects text and negatives with a message', () => {
    expect(validateAmount('abc', 'Opening balance')).toEqual({ error: expect.stringContaining('must be a number') });
    expect(validateAmount('-50', 'Opening balance')).toEqual({ error: expect.stringContaining("can't be negative") });
    expect(validateAmount('12.345', 'Value')).toHaveProperty('error');
    expect(validateAmount('1.2.3', 'Value')).toHaveProperty('error');
  });
  it('accepts blanks, RM prefixes and commas', () => {
    expect(validateAmount('', 'Opening balance')).toEqual({ cents: 0 });
    expect(validateAmount('', 'Value', { required: true })).toHaveProperty('error');
    expect(validateAmount('RM 1,250.50', 'Opening balance')).toEqual({ cents: 125050 });
    expect(validateAmount('0', 'Opening balance')).toEqual({ cents: 0 });
  });
  it('validates interest rates', () => {
    expect(validateRate('')).toEqual({ rate: null });
    expect(validateRate('3.5')).toEqual({ rate: 3.5 });
    expect(validateRate('abc')).toHaveProperty('error');
    expect(validateRate('-1')).toHaveProperty('error');
  });
});

describe('C4: category nesting is limited to two levels', () => {
  const cats: CatNode[] = [
    { id: 'food', parent_id: null, kind: 'expense', name: 'Food & Drinks' },
    { id: 'mamak', parent_id: 'food', kind: 'expense', name: 'Mamak' },
    { id: 'transport', parent_id: null, kind: 'expense', name: 'Transport' },
    { id: 'petrol', parent_id: 'transport', kind: 'expense', name: 'Petrol' },
    { id: 'salary', parent_id: null, kind: 'income', name: 'Salary' },
    { id: 'roblox', parent_id: null, kind: 'expense', name: 'Roblox' },
  ];
  it('blocks moving a parent that has children under another category', () => {
    expect(nestingError(cats, 'transport', 'food')).toMatch(/Petrol/);
  });
  it('blocks nesting under a sub-category, under itself, or across kinds', () => {
    expect(nestingError(cats, 'roblox', 'mamak')).toMatch(/already a sub-category/);
    expect(nestingError(cats, undefined, 'mamak')).toMatch(/already a sub-category/);
    expect(nestingError(cats, 'roblox', 'roblox')).toMatch(/itself/);
    expect(nestingError(cats, 'roblox', 'salary')).toMatch(/mixed/);
  });
  it('allows valid moves', () => {
    expect(nestingError(cats, 'roblox', 'food')).toBeNull();
    expect(nestingError(cats, undefined, 'food')).toBeNull();
    expect(nestingError(cats, 'transport', null)).toBeNull();
  });
});

describe('W12 / EXTRA-2: liabilities list and day-change %', () => {
  it('keeps paid-off cards and loans listed', () => {
    expect(showAsLiability('credit', 0)).toBe(true);
    expect(showAsLiability('loan', 0)).toBe(true);
    expect(showAsLiability('bank', 0)).toBe(false);
    // B3 (24 Nov 2026): an overdrawn cash/bank/e-wallet account stays in its own section, not under debts.
    expect(showAsLiability('cash', -1850)).toBe(false);
    expect(showAsLiability('bank', -6550)).toBe(false);
    expect(showAsLiability('ewallet', -100)).toBe(false);
  });
  it('divides by what the investments were worth before today, not by net worth', () => {
    // +RM 517.09 on investments now worth RM 7,800 (net worth negative because of a loan)
    expect(dayChangePct(51709, 780000)).toBeCloseTo(51709 / (780000 - 51709), 10);
    expect(dayChangePct(0, 0)).toBeNull();
  });
});

describe('EXTRA-3: AI errors are plain', () => {
  it('maps a bad Groq key to a next step', () => {
    const m = friendlyAiError({ provider: 'groq', status: 401, message: 'Invalid API Key' });
    expect(m).toMatch(/Settings → AI/);
    expect(m).toMatch(/console\.groq\.com/);
  });
  it('maps limits, network failures and bad keys', () => {
    expect(friendlyAiError({ provider: 'groq', status: 429 })).toMatch(/Wait a minute/);
    expect(friendlyAiError({ provider: 'gemini', status: 429 })).toMatch(/Wait a minute/);
    expect(friendlyAiError({ provider: 'groq' })).toMatch(/Couldn't reach Groq.*internet connection/);
    expect(friendlyAiError({ provider: 'gemini', status: 400, message: 'API key not valid. Please pass a valid API key.' })).toMatch(/rejected your Gemini key/);
  });
});
