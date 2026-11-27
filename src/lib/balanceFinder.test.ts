import { describe, expect, it } from 'vitest';
import { findBalance, readBalanceReply } from './balanceFinder';

describe('findBalance', () => {
  it('reads a TNG wallet screen', () => {
    const g = findBalance(['10:59', "Touch 'n Go eWallet", 'Wallet Balance', 'RM 429.40', 'Reload', 'Transactions', 'RM 12.00']);
    expect(g.provider?.key).toBe('tng');
    expect(g.balance).toBe(42940);
    expect(g.confidence).toBe('high');
  });

  it('reads a Maybank MAE screen with the amount on the label line', () => {
    const g = findBalance(['MAE', 'Savings Account-i', 'Available Balance RM 1,234.56', 'Account no 1234 5678 9012']);
    expect(g.provider?.key).toBe('maybank');
    expect(g.balance).toBe(123456);
  });

  it('accepts a bare big number under the label', () => {
    const g = findBalance(['Ryt Bank', 'Total balance', '8,020.15', 'as of 25 Nov 2026']);
    expect(g.provider?.key).toBe('ryt');
    expect(g.balance).toBe(802015);
  });

  it('does not take the date from "Balance as of 25 Nov"', () => {
    const g = findBalance(['CIMB', 'Balance as of 25 Nov', 'RM 50.00']);
    expect(g.balance).toBe(5000);
  });

  it('takes the RM amount, not a date, on the label line', () => {
    const g = findBalance(['CIMB', 'Balance as at 24 Nov RM 1,234.56']);
    expect(g).toMatchObject({ balance: 123456, confidence: 'high' });
  });

  it('ignores account numbers in the fallback', () => {
    const g = findBalance(['Acct 1234567 RM 50.00', 'RM 12.00']);
    expect(g).toMatchObject({ balance: 5000, confidence: 'low' });
  });

  it('does not call a bank screenshot GrabPay because of a Grab ride row', () => {
    const g = findBalance(['Savings Account-i', 'Available Balance', 'RM 2,000.00', 'GRAB* RIDE -RM 12.00']);
    expect(g.provider).toBeNull();
    expect(g.balance).toBe(200000);
  });

  it('falls back to the largest RM amount', () => {
    const g = findBalance(['Some app', 'RM 12.00', 'RM 300.50', 'RM 3.00']);
    expect(g).toMatchObject({ provider: null, balance: 30050, confidence: 'low' });
  });

  it('finds nothing without amounts', () => {
    expect(findBalance(['Hello'])).toMatchObject({ balance: null, confidence: 'none' });
  });
});

describe('readBalanceReply', () => {
  it('normalises the AI reply', () => {
    expect(readBalanceReply({ provider: 'GXBank', account_name: null, balance: '1,050.5', currency: 'MYR' })).toEqual({ provider: 'GXBank', accountName: null, balance: 105050 });
    expect(readBalanceReply({ balance: null })).toEqual({ provider: null, accountName: null, balance: null });
    expect(readBalanceReply({ balance: 'not shown' }).balance).toBeNull();
    expect(readBalanceReply({ balance: 'N/A' }).balance).toBeNull();
  });
});
