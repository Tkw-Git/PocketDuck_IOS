import { describe, expect, it } from 'vitest';
import { applyKey, centsToKeypad, evaluate, formatKeypad, hasOperator, keypadCents, keypadNumber, resolveKeypad, type KeypadKey } from './keypad';
import { parseAmount, validateAmount } from './money';

const type = (keys: KeypadKey[], decimals?: number) => keys.reduce((v, k) => applyKey(v, k, { decimals, max: decimals === 0 ? 31 : undefined }).value, '');

describe('parseAmount: commas, paste and odd input (bug B6)', () => {
  const cases: [string, number | null][] = [
    ['12,50', 1250],
    ['12,5', 1250],
    ['1,2', 120],
    ['1,234', 123400],
    ['1,234.50', 123450],
    ['1,234,567.89', 123456789],
    ['1 234.50', 123450],
    ['12.50', 1250],
    ['RM 12.50', 1250],
    ['RM12.50 ', 1250],
    ['MYR 12.50', 1250],
    ['Total: RM 12.50', 1250],
    ['24/11 Grab RM 12.50', 1250],
    ['-12.50', 1250],
    ['１２.５０', 1250],
    ['12.50\n', 1250],
    ['1.234', null],
    ['12,345,6', null],
    ['abc', null],
    ['0', null],
    ['', null],
  ];
  it.each(cases)('%j → %s', (input, cents) => {
    expect(parseAmount(input)).toBe(cents);
  });
});

describe('validateAmount keeps rejecting text and negatives', () => {
  it('reads commas the same way', () => {
    expect(validateAmount('12,50', 'Value')).toEqual({ cents: 1250 });
    expect(validateAmount('1,250.50', 'Value')).toEqual({ cents: 125050 });
  });
  it('rejects bad input with a message', () => {
    expect(validateAmount('-5', 'Value')).toHaveProperty('error');
    expect(validateAmount('abc', 'Value')).toHaveProperty('error');
    expect(validateAmount('', 'Value', { required: true })).toHaveProperty('error');
    expect(validateAmount('', 'Value')).toEqual({ cents: 0 });
  });
});

describe('amount keypad', () => {
  it('builds a number from key presses', () => {
    expect(type(['1', '2', '.', '5'])).toBe('12.5');
    expect(type(['1', '0', '0'])).toBe('100');
  });
  it('allows only one dot and at most 2 decimals', () => {
    expect(type(['1', '.', '.', '5'])).toBe('1.5');
    expect(type(['1', '.', '2', '3', '4'])).toBe('1.23');
    expect(applyKey('1.23', '4').rejected).toBe(true);
  });
  it('starts a lone dot as 0. and drops leading zeros', () => {
    expect(type(['.', '5'])).toBe('0.5');
    expect(type(['0', '0', '5'])).toBe('5');
    expect(type(['0', '0'])).toBe('0');
    expect(type(['0', '.', '0', '5'])).toBe('0.05');
  });
  it('caps the value at 9,999,999.99', () => {
    expect(type(['9', '9', '9', '9', '9', '9', '9', '9'])).toBe('9999999');
    expect(applyKey('9999999', '9').rejected).toBe(true);
  });
  it('supports more decimals for quantities', () => {
    expect(type(['0', '.', '1', '2', '3', '4'], 4)).toBe('0.1234');
    expect(type(['1', '.', '5'], 0)).toBe('15');
  });
  it('deletes and clears', () => {
    expect(applyKey('12.5', 'back').value).toBe('12.');
    expect(applyKey('12.5', 'clear').value).toBe('');
    expect(applyKey('', 'back').rejected).toBe(true);
  });
  it('formats for display and loads stored cents', () => {
    expect(formatKeypad('')).toBe('0.00');
    expect(formatKeypad('1234.5')).toBe('1,234.5');
    expect(formatKeypad('1234567')).toBe('1,234,567');
    expect(formatKeypad('0.')).toBe('0.');
    expect(centsToKeypad(1250)).toBe('12.50');
    expect(centsToKeypad(0)).toBe('');
    // What the keypad shows always parses back to the same amount.
    expect(parseAmount(type(['1', '2', '3', '4', '.', '5']))).toBe(123450);
  });
});

describe('keypad calculator', () => {
  it('works out sums with × and ÷ before + and −', () => {
    expect(evaluate('12+3×2')).toBe(18);
    expect(evaluate('10-4÷2')).toBe(8);
    expect(evaluate('2×3×4')).toBe(24);
    expect(evaluate('100÷4+0.5')).toBe(25.5);
    expect(evaluate('12+')).toBe(12); // trailing operator ignored
    expect(evaluate('5÷0')).toBeNull();
    expect(evaluate('')).toBeNull();
  });
  it('builds sums from key presses', () => {
    expect(type(['1', '2', '+', '3', '×', '2'])).toBe('12+3×2');
    expect(type(['1', '2', '+', '×', '2'])).toBe('12×2'); // second operator swaps the first
    expect(type(['+'])).toBe(''); // cannot start with an operator
    expect(type(['1', '2', '.', '+', '1'])).toBe('12+1'); // a dangling dot is dropped
    expect(type(['1', '.', '5', '+', '2', '.', '2', '5', '9'])).toBe('1.5+2.25'); // 2 decimals per number
  });
  it('= replaces the sum with the result', () => {
    expect(type(['1', '2', '+', '3', '×', '2', '='])).toBe('18');
    expect(type(['1', '0', '÷', '3', '='])).toBe('3.33');
    expect(applyKey('12', '=').rejected).toBe(true); // nothing to work out
    expect(applyKey('5-9', '=').rejected).toBe(true); // negative result
    expect(applyKey('5÷0', '=').rejected).toBe(true);
    expect(applyKey('9999999×2', '=').rejected).toBe(true); // over the max
  });
  it('gives cents and display for sums', () => {
    expect(keypadCents('12+3×2')).toBe(1800);
    expect(keypadCents('12.5')).toBe(1250);
    expect(keypadCents('5-9')).toBeNull();
    expect(keypadCents('')).toBeNull();
    expect(keypadNumber('10+2.5')).toBe(12.5);
    expect(hasOperator('12+3')).toBe(true);
    expect(hasOperator('12')).toBe(false);
    expect(formatKeypad('1234.5+20×3')).toBe('1,234.5 + 20 × 3');
    expect(formatKeypad('100-5')).toBe('100 − 5');
    expect(formatKeypad('12+')).toBe('12 +');
    expect(resolveKeypad('12+3×2')).toBe('18');
    expect(resolveKeypad('12.')).toBe('12');
    expect(resolveKeypad('7')).toBe('7');
  });
  it('day-of-month style fields: whole numbers with a small max', () => {
    expect(type(['3', '5'], 0)).toBe('3'); // 35 > 31 rejected when max is 31
  });
});
