import { describe, expect, it } from 'vitest';
import { cardColor, detectProvider, readableOn } from './banks';

describe('detectProvider', () => {
  it.each([
    ['Tng', 'tng'],
    ["Touch 'n Go eWallet", 'tng'],
    ['Ryt Bank', 'ryt'],
    ['MAE', 'maybank'],
    ['Maybank2u savings', 'maybank'],
    ['CIMB Octo', 'cimb'],
    ['Public Bank', 'publicbank'],
    ['HLB Connect', 'hongleong'],
    ['Boost Bank', 'boostbank'],
    ['Boost', 'boost'],
    ['GrabPay', 'grabpay'],
    ['KWSP', 'epf'],
    ['ASB', 'asnb'],
  ])('%s → %s', (name, key) => {
    expect(detectProvider(name)?.key).toBe(key);
  });

  it('returns null for unknown names', () => {
    expect(detectProvider('Wallet')).toBeNull();
    expect(detectProvider('Cash')).toBeNull();
    expect(detectProvider('')).toBeNull();
  });

  it('strict mode needs the wallet full name', () => {
    expect(detectProvider('GRAB* RIDE', { strict: true })).toBeNull();
    expect(detectProvider('Shopee order', { strict: true })).toBeNull();
    expect(detectProvider('GrabPay Wallet', { strict: true })?.key).toBe('grabpay');
    expect(detectProvider('Grab')?.key).toBe('grabpay');
  });

  it('takes the first provider in screenshot text', () => {
    expect(detectProvider('Maybank2u\nTransfer to CIMB\nAvailable balance RM 1,200.00')?.key).toBe('maybank');
  });
});

describe('colours', () => {
  it('uses the brand colour when Auto', () => {
    expect(cardColor({ name: 'Maybank', type: 'bank', color: 'auto' })).toBe('#FFC72C');
    expect(cardColor({ name: 'Maybank', type: 'bank', color: '#123456' })).toBe('#123456');
    expect(cardColor({ name: 'Wallet', type: 'cash', color: 'auto' })).toBe('#1F5C4A');
  });
  it('picks readable text', () => {
    expect(readableOn('#FFC72C')).toBe('#1A1A1A');
    expect(readableOn('#22304A')).toBe('#FFFFFF');
  });
});
