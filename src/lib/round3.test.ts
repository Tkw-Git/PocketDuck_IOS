// Fix round 3: R&D's failing inputs from the round 2 re-test (V1_TEST_RESULTS.md, "Re-test round 2 (R&D)").
import { describe, expect, it } from 'vitest';
import { findBill, findDate, sureEnough } from './billFinder';
import { buildImport, detectNumberFormat, guessMapping, parseAmountCell, parseCsv, parseDateCell, planImport, type ImportRow } from './importer';
import { cleanShopName } from './merchant';
import { monthNumber } from './months';

const TODAY = '2026-11-24';
const csv = (text: string, opts: Partial<Parameters<typeof buildImport>[2]> = {}) => {
  const rows = parseCsv(text);
  return buildImport(rows.slice(1), guessMapping(rows[0]), { dateFormat: 'auto', negativeIsExpense: true, today: TODAY, ...opts });
};

describe('R2-B1 decimal commas are never read as thousands', () => {
  it('F11: "-12,50" in a semicolon file is -12.50, found automatically', () => {
    const out = csv('Date;Description;Amount;Account\n2026-11-18;Decimal comma;-12,50;Cash');
    expect(out.numberFormat).toBe('comma');
    expect(out.rows[0]).toMatchObject({ type: 'expense', amount: 1250 });
  });
  it('"1.250,50" is 1,250.50 with the 1.234,50 format, and refused with 1,234.50', () => {
    expect(parseAmountCell('1.250,50', 'comma')).toBe(125050);
    expect(parseAmountCell('1.250,50', 'dot')).toBeNull();
    expect(parseAmountCell('12,50', 'dot')).toBeNull();
    expect(parseAmountCell('1,250.50', 'dot')).toBe(125050);
  });
  it('mixed or unclear columns warn instead of guessing silently; misfit rows become problems', () => {
    const mixed = csv('Date,Description,Amount\n2026-11-18,A,"-12,50"\n2026-11-18,B,-3.50\n2026-11-18,C,-4.00');
    expect(mixed.numberFormat).toBe('dot');
    expect(mixed.warnings.join(' ')).toMatch(/decimal comma/);
    expect(mixed.problems).toEqual([{ line: 2, message: 'Amount "-12,50" not understood as 1,234.50.' }]);
    expect(detectNumberFormat(['1,250'])).toEqual({ format: 'dot', ambiguous: true });
    expect(detectNumberFormat(['1,250.00', '12.50'])).toEqual({ format: 'dot', ambiguous: false });
  });
  it('the Number format option overrides the guess', () => {
    const out = csv('Date,Description,Amount\n2026-11-18,A,"1,250"', { numberFormat: 'comma' });
    expect(out.rows[0].amount).toBe(125);
    expect(out.warnings).toEqual([]);
  });
});

describe('R2-B2 re-importing a transfer is a duplicate', () => {
  const accounts = [
    { id: 'bank', name: 'Bank Account' },
    { id: 'tng', name: "Touch 'n Go eWallet" },
  ];
  const row: ImportRow = { line: 2, type: 'transfer', amount: 5000, date: '2026-11-08', time: null, merchant: 'Move to TNG', note: null, category: null, account: 'Bank Account', toAccount: "Touch 'n Go eWallet" };
  const opts = { defaultAccountId: 'bank', createMissing: true, skipDuplicates: true };
  it('F3: same amount, day and both accounts -> skipped', () => {
    const existing = [{ id: 't1', amount: 5000, date: '2026-11-08', merchantKey: 'move to tng', type: 'transfer' as const, accountId: 'bank', toAccountId: 'tng' }];
    const plan = planImport([row], { categories: [], accounts, existing }, opts);
    expect(plan.duplicates).toBe(1);
    expect(plan.txns).toEqual([]);
  });
  it('the other direction, or with skip off, is still imported', () => {
    const existing = [{ id: 't1', amount: 5000, date: '2026-11-08', merchantKey: '', type: 'transfer' as const, accountId: 'tng', toAccountId: 'bank' }];
    expect(planImport([row], { categories: [], accounts, existing }, opts).txns).toHaveLength(1);
    expect(planImport([row], { categories: [], accounts, existing: [{ ...existing[0], accountId: 'bank', toAccountId: 'tng' }] }, { ...opts, skipDuplicates: false }).txns).toHaveLength(1);
  });
  it('an existing transfer does not make an expense of the same amount look like a duplicate', () => {
    const existing = [{ id: 't1', amount: 5000, date: '2026-11-08', merchantKey: '', type: 'transfer' as const, accountId: 'bank', toAccountId: 'tng' }];
    const plan = planImport([{ ...row, type: 'expense', toAccount: null, merchant: 'Kedai' }], { categories: [], accounts, existing }, opts);
    expect(plan.txns).toHaveLength(1);
  });
});

describe('R2-B3 rounded totals', () => {
  const BF02 = 'RESTORAN ALI MAJU\nJln SS2/24, Petaling Jaya\n23-11-2026 13:05\nMee Goreng Mamak       8.50\nMilo Ais               4.00\nRoti Telur             3.00\nService Chg 10%        1.55\nTotal                 16.96\nRounding Adj          -0.01\nTotal After Rounding  16.95\nTunai                 20.00\nBaki                   3.05';
  it('BF-02: the after-rounding total wins, and the conflict blocks auto-add', () => {
    const b = findBill(BF02, TODAY);
    expect(b.total).toBe(1695);
    expect(b.confidence).toBe('low');
    expect(sureEnough(b, true)).toBe(false);
  });
  it('cash minus change that disagrees with the total lowers confidence', () => {
    const b = findBill('KEDAI A\n20/11/2026\nTOTAL 16.96\nCASH 20.00\nCHANGE 3.05', TODAY);
    expect(b.total).toBe(1696);
    expect(b.confidence).toBe('low');
    expect(b.notes.join(' ')).toMatch(/Cash minus change/);
  });
});

describe('R2-B4 "All are expenses"', () => {
  it('F9: every row is an expense whatever its sign', () => {
    const out = csv('Date,Description,Amount\n2026-11-16,Neg expense,-12.50\n2026-11-16,Positive row,30.00', { negativeIsExpense: false });
    expect(out.rows.map((r) => [r.type, r.amount])).toEqual([
      ['expense', 1250],
      ['expense', 3000],
    ]);
  });
});

describe('R2-B5 currency touching the number', () => {
  it('RM1,250.50, RM12, MYR12.00, -RM12.50', () => {
    expect(parseAmountCell('RM1,250.50')).toBe(125050);
    expect(parseAmountCell('RM12')).toBe(1200);
    expect(parseAmountCell('MYR12.00')).toBe(1200);
    expect(parseAmountCell('-RM12.50')).toBe(-1250);
  });
});

describe('R2-B6 month names (English and Malay)', () => {
  it('F10: "12 November 2026" and "November 12, 2026" import', () => {
    expect(parseDateCell('12 November 2026', 'dmy')?.date).toBe('2026-11-12');
    expect(parseDateCell('November 12, 2026', 'dmy')?.date).toBe('2026-11-12');
    expect(parseDateCell('3 Disember 2025', 'dmy')?.date).toBe('2025-12-03');
    expect(parseDateCell('15 Ogos 2026', 'dmy')?.date).toBe('2026-08-15');
    const out = csv('Date,Description,Amount,Account\n12 November 2026,Full month name,-5.00,Cash\n12 Nov 2026,Short,-6.00,Cash\n2026-11-17,RM no space,"RM1,250.50",Cash\n2026-11-17,RM with space,"RM 1,250.50",Cash');
    expect(out.problems).toEqual([]);
    expect(out.rows.map((r) => r.amount)).toEqual([500, 600, 125050, 125050]);
  });
  it('BF-11: "15 Mac 2026" on a receipt', () => {
    expect(findDate('15 Mac 2026', TODAY)).toBe('2026-03-15');
    expect(findDate('2 Okt 2026', TODAY)).toBe('2026-10-02');
    expect(monthNumber('Sept')).toBe(9);
    expect(monthNumber('Novem', true)).toBe(11);
    expect(monthNumber('Marie', true)).toBeNull(); // an item name, not March
  });
});

describe('R2-B7 e-wallet single payment', () => {
  it('BF-08: TNG payment detail', () => {
    const b = findBill('Payment\nMYDIN\n-RM12.50\nStatus  Successful\nDate/Time  21/11/2026 10:21:33\nPayment method  eWallet Balance\nTransaction No.  2026112110213300001', TODAY);
    expect(b).toMatchObject({ merchant: 'Mydin', total: 1250, date: '2026-11-21', time: '10:21', looksLikeList: false });
  });
  it('"Payment to X" names the shop', () => {
    expect(findBill('Payment to 7-ELEVEN\nRM 5.60\nSuccessful\n19 Nov 2026 22:10', TODAY)).toMatchObject({ merchant: '7-Eleven', total: 560 });
  });
});

describe('R2-B8 ambiguous dates', () => {
  it('F8: 03/04 and 05/06 are read day-first and the preview warns', () => {
    const out = csv('Date,Description,Amount,Account\n03/04/2026,Ambiguous A,-1.00,Cash\n05/06/2026,Ambiguous B,-2.00,Cash');
    expect(out.rows.map((r) => r.date)).toEqual(['2026-04-03', '2026-06-05']);
    expect(out.warnings.join(' ')).toMatch(/day\/month or month\/day/);
  });
  it('no warning once a day above 12 proves the format, or the format is chosen', () => {
    expect(csv('Date,Description,Amount\n03/04/2026,A,-1\n25/04/2026,B,-1').warnings).toEqual([]);
    expect(csv('Date,Description,Amount\n03/04/2026,A,-1', { dateFormat: 'mdy' }).warnings).toEqual([]);
  });
});

describe('R2-B9 Excel times', () => {
  it('13:44:59.999 from a day fraction is 13:45', () => {
    expect(parseDateCell(new Date(Date.UTC(2026, 10, 14, 13, 44, 59, 999)), 'dmy')).toEqual({ date: '2026-11-14', time: '13:45' });
    expect(parseDateCell(46340.572916666664, 'dmy')).toEqual({ date: '2026-11-14', time: '13:45' });
  });
});

describe('R2-B10 shop names', () => {
  it('drops S/B, Sdn Bhd, (M) and registration numbers', () => {
    expect(cleanShopName('99 SPEED MART S/B (519537-X)')).toBe('99 SPEED MART');
    expect(cleanShopName('MR. D.I.Y. (M) SDN BHD')).toBe('MR. DIY');
    expect(cleanShopName('Tealive Bhd')).toBe('Tealive');
    expect(findBill('99 SPEED MART S/B (519537-X)\n20/11/2026\nTOTAL 26.55', TODAY).merchant).toBe('99 Speed Mart');
  });
  it('BF-06: GrabFood uses the restaurant', () => {
    const b = findBill('GrabFood\nOrder from KFC - Bangsar\n23 Nov 2026 12:31 PM\n2x Snack Plate          RM 25.80\nSubtotal               RM 30.30\nTotal                   RM 34.50', TODAY);
    expect(b.merchant).toBe('KFC Bangsar');
  });
  it('import cleans shop names too', () => {
    expect(csv('Date,Description,Amount\n2026-11-01,KEDAI ALI SDN BHD,-5').rows[0].merchant).toBe('Kedai Ali');
  });
});

describe('R2-B11 far-future import dates', () => {
  it('2099 is refused; tomorrow is allowed (time-zone slack)', () => {
    const out = csv('Date,Description,Amount\n2099-01-01,Typo,-5\n2026-11-25,Tomorrow,-5');
    expect(out.problems).toEqual([{ line: 2, message: 'Date is in the future (2099-01-01).' }]);
    expect(out.rows).toHaveLength(1);
  });
});
