// Sample texts are written in the style of Malaysian bank / e-wallet alerts; they are not copies of real ones.
// Replace / extend with Tkw's real notifications once collected (Settings → Bank notifications → Recent).
import { describe, expect, it } from 'vitest';
import { findTransferPair, parseNotification, whenOf } from './notifParse';

describe('parseNotification', () => {
  it('reads a payment with the shop', () => {
    expect(parseNotification('TNG eWallet', 'You have paid RM12.50 to ZUS Coffee via DuitNow QR.')).toEqual({ kind: 'expense', amount: 1250, merchant: 'ZUS Coffee' });
    expect(parseNotification('Payment successful', 'RM 80.00 spent at Shell Petrol Jalan Ampang on 24 Nov.')).toEqual({ kind: 'expense', amount: 8000, merchant: 'Shell Petrol Jalan Ampang' });
  });
  it('reads money received and who sent it', () => {
    expect(parseNotification('Money In', "You've received RM30.00 from ALI BIN ABU via DuitNow.")).toEqual({ kind: 'income', amount: 3000, merchant: 'ALI BIN ABU' });
    expect(parseNotification('DuitNow', 'RM1,250.50 has been credited to your account from SYARIKAT ABC SDN BHD.')).toMatchObject({ kind: 'income', amount: 125050 });
  });
  it('reads Malay alerts', () => {
    expect(parseNotification('Bayaran', 'Bayaran RM15.90 kepada 99 Speedmart berjaya.')).toEqual({ kind: 'expense', amount: 1590, merchant: '99 Speedmart' });
    expect(parseNotification('Wang masuk', 'Anda telah terima RM50.00 daripada MEI LING.')).toMatchObject({ kind: 'income', amount: 5000, merchant: 'MEI LING' });
  });
  it('marks reloads (they pair with the bank side as a transfer)', () => {
    expect(parseNotification('Reload successful', 'Your eWallet has been reloaded with RM50.00 from Maybank.')).toMatchObject({ kind: 'reload', amount: 5000 });
  });
  it('ignores OTPs, promos and texts without an amount', () => {
    expect(parseNotification('TAC', 'Your TAC for RM500.00 transfer is 123456. Do not share.')).toBeNull();
    expect(parseNotification('Weekend deal!', 'Win up to RM100 cashback vouchers this weekend')).toBeNull();
    expect(parseNotification('Security', 'New device login detected')).toBeNull();
  });
  it('dates a notification in local time', () => {
    const ms = new Date(2026, 10, 24, 9, 5).getTime();
    expect(whenOf(ms)).toEqual({ date: '2026-11-24', time: '09:05' });
  });
});

describe('findTransferPair', () => {
  const t0 = 1_700_000_000_000;
  const bank = { id: 'b', kind: 'expense' as const, amount: 5000, accountId: 'mbb', postedAt: t0 };
  const wallet = { id: 'w', kind: 'reload' as const, amount: 5000, accountId: 'tng', postedAt: t0 + 30_000 };
  it('pairs a bank debit with a wallet reload of the same amount within 10 minutes', () => {
    expect(findTransferPair(bank, [wallet])?.id).toBe('w');
    expect(findTransferPair(wallet, [bank])?.id).toBe('b');
  });
  it('does not pair different amounts, the same account, or far-apart times', () => {
    expect(findTransferPair(bank, [{ ...wallet, amount: 5001 }])).toBeNull();
    expect(findTransferPair(bank, [{ ...wallet, accountId: 'mbb' }])).toBeNull();
    expect(findTransferPair(bank, [{ ...wallet, postedAt: t0 + 11 * 60_000 }])).toBeNull();
    expect(findTransferPair({ ...bank, accountId: null }, [wallet])).toBeNull();
  });
});
