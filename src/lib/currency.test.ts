import { describe, expect, it } from 'vitest';
import {
  canHoldCurrency, convertMinor, currencyChoices, formatCurrency, isForeign, keypadToMinorUnits, minorToFieldText, minorToKeypadText, minorToRm, normCode,
  rmToMinor, transferMoney,
} from './currency';

describe('currency helpers', () => {
  it('normalises codes and knows which account types can hold another currency', () => {
    expect(normCode(' cny ')).toBe('CNY');
    expect(normCode('')).toBe('MYR');
    expect(normCode(null)).toBe('MYR');
    expect(normCode('RM')).toBe('MYR'); // not a 3-letter code
    expect(isForeign('MYR')).toBe(false);
    expect(isForeign('CNY')).toBe(true);
    expect(canHoldCurrency('cash')).toBe(true);
    expect(canHoldCurrency('ewallet')).toBe(true);
    expect(canHoldCurrency('credit')).toBe(false);
    expect(canHoldCurrency('investment')).toBe(false);
  });

  it('converts minor units to RM sen and back, keeping the sign', () => {
    expect(minorToRm(1000, 'CNY', 0.62)).toBe(620); // CNY 10.00 → RM 6.20
    expect(minorToRm(-1000, 'CNY', 0.62)).toBe(-620);
    expect(minorToRm(3000, 'JPY', 0.0301)).toBe(9030); // JPY has no minor unit
    expect(minorToRm(1234, 'MYR', 99)).toBe(1234);
    expect(rmToMinor(620, 'CNY', 0.62)).toBe(1000);
    expect(rmToMinor(9030, 'JPY', 0.0301)).toBe(3000);
    expect(rmToMinor(500, 'CNY', 0)).toBe(0);
  });

  it('reads keypad values in the currency’s decimals', () => {
    expect(keypadToMinorUnits(1050, 'CNY')).toBe(1050); // 10.50
    expect(keypadToMinorUnits(300000, 'JPY')).toBe(3000); // "3000" on the keypad
    expect(minorToKeypadText(3000, 'JPY')).toBe('3000');
    expect(minorToKeypadText(1050, 'CNY')).toBe('10.5');
    expect(minorToFieldText(1000, 'CNY')).toBe('10.00');
    expect(minorToFieldText(3000, 'JPY')).toBe('3000');
  });

  it('formats with the code so yuan and yen never look alike', () => {
    expect(formatCurrency(1000, 'CNY')).toBe('CNY 10.00');
    expect(formatCurrency(300000, 'JPY')).toBe('JPY 300,000');
    expect(formatCurrency(-550, 'SGD')).toBe('-SGD 5.50');
    expect(formatCurrency(1000, 'MYR', { sign: true })).toBe('+RM 10.00');
  });

  it('offers held currencies first, MYR always first, no duplicates', () => {
    const c = currencyChoices(['NZD', 'CNY']);
    expect(c[0]).toBe('MYR');
    expect(c.slice(1, 3)).toEqual(['NZD', 'CNY']);
    expect(new Set(c).size).toBe(c.length);
  });

  it('converts across two foreign currencies through RM', () => {
    // CNY 10 at RM 0.62 = RM 6.20 = JPY 206 at RM 0.0301
    expect(convertMinor(1000, 'CNY', 0.62, 'JPY', 0.0301)).toBe(206);
    expect(convertMinor(10000, 'MYR', 1, 'CNY', 0.62)).toBe(16129);
  });

  it('builds transfer money fields with the RM side as the RM amount', () => {
    // RM 100 from Cash into Cash CNY: CNY 150 arrived at the money changer.
    expect(transferMoney(10000, 'MYR', 1, 15000, 'CNY')).toEqual({
      amount: 10000, currency: 'MYR', orig_amount: null, orig_currency: null, fx_rate: null, to_amount: 15000, to_currency: 'CNY',
    });
    // CNY 150 back into RM: RM 98 arrived, which is the RM amount.
    expect(transferMoney(15000, 'CNY', 0.62, 9800, 'MYR')).toEqual({
      amount: 9800, currency: 'CNY', orig_amount: 15000, orig_currency: 'CNY', fx_rate: 0.62, to_amount: null, to_currency: null,
    });
    // CNY to CNY: the receiving side reads what left.
    expect(transferMoney(500, 'CNY', 0.62, 500, 'CNY')).toMatchObject({ amount: 310, orig_amount: 500, to_amount: null });
    // RM to RM is unchanged from before currencies.
    expect(transferMoney(2500, 'MYR', 1, 2500, 'MYR')).toEqual({
      amount: 2500, currency: 'MYR', orig_amount: null, orig_currency: null, fx_rate: null, to_amount: null, to_currency: null,
    });
  });
});
