// Bill finder rules on sample Malaysian receipt text (as ML Kit returns it, one line per row).
import { describe, expect, it } from 'vitest';
import { billDraft, findBill, findDate, findMerchant, findTime, sureEnough, type OcrLine } from './billFinder';

const TODAY = '2026-11-24';

const MAMAK = `RESTORAN ALI MAJU SDN BHD
(1234567-X)
NO 12, JALAN SS2/24, 47300 PETALING JAYA
TEL: 03-7876 1234
SST REG NO: W10-1808-32000123
TAX INVOICE
Date: 12/11/2026   Time: 13:45
Table: 7   Cashier: Siti
2 x Nasi Lemak Ayam      11.00
2 x Teh Tarik             5.00
SUBTOTAL                 16.00
SST 6%                    0.96
TOTAL                    16.96
CASH                     20.00
CHANGE                    3.04
Terima kasih`;

const SPEEDMART = `99 SPEED MART S/B
Lot 3, Jalan Bukit 2, Taman Bukit Indah
81200 Johor Bahru
RESIT
14-11-2026 21:07
MILO 1KG                 17.99
GARDENIA ORIGINAL         4.20
TOTAL ITEMS: 2
TOTAL QTY: 2
Total (RM)               22.19
Rounding                 -0.04
NET TOTAL                22.15
TUNAI                    50.00
BAKI                     27.85`;

const PETRONAS = `PETRONAS
Stesen Minyak PETRONAS Bangsar
2026-11-20 08:15:33
Pump 3  RON95
Litre   30.000
Unit price 2.05
JUMLAH (RM)              61.50
Payment: Visa ****1234`;

const SHOPEE = `Order Completed
Shopee
Order ID 241120ABCD
Ordered on 18 Nov 2026 22:41
Merchandise Subtotal RM45.90
Shipping Fee RM4.90
Shopee Voucher -RM5.00
Order Total RM45.80`;

const CHINESE = `好味道海鲜楼
HO MEI TAO SEAFOOD RESTAURANT
22/11/2026 19:30
炒饭 x2      24.00
小计          24.00
服务费 10%     2.40
总计          26.40`;

const SCREENSHOT = `Transactions
Touch 'n Go eWallet
Restoran Ali  20 Nov 2026  -RM12.50
Reload  19 Nov 2026  +RM50.00
PLUS Toll  19 Nov 2026  -RM5.60
Grab  18 Nov 2026  -RM18.20`;

describe('bill finder: totals', () => {
  it('mamak receipt: TOTAL, confirmed by cash - change', () => {
    const b = findBill(MAMAK, TODAY);
    expect(b.total).toBe(1696);
    expect(b.date).toBe('2026-11-12');
    expect(b.time).toBe('13:45');
    expect(b.merchant).toBe('Restoran Ali Maju');
    expect(b.confidence).toBe('high');
  });
  it('prefers NET TOTAL after rounding over Total (RM), skips TOTAL ITEMS / QTY', () => {
    const b = findBill(SPEEDMART, TODAY);
    expect(b.total).toBe(2215);
    expect(b.date).toBe('2026-11-14');
    expect(b.time).toBe('21:07');
    expect(b.merchant).toBe('99 Speed Mart');
    expect(b.confidence).toBe('low'); // 22.19 and 22.15 both look like totals: check it (round 3, R2-B3)
  });
  it('JUMLAH (RM) on a petrol slip, ISO date', () => {
    const b = findBill(PETRONAS, TODAY);
    expect(b.total).toBe(6150);
    expect(b.date).toBe('2026-11-20');
    expect(b.time).toBe('08:15');
    expect(b.merchant).toBe('Petronas');
  });
  it('e-receipt "Order Total", text month date, ignores subtotal and voucher', () => {
    const b = findBill(SHOPEE, TODAY);
    expect(b.total).toBe(4580);
    expect(b.date).toBe('2026-11-18');
    expect(b.time).toBe('22:41');
  });
  it('Chinese 总计 and 小计', () => {
    const b = findBill(CHINESE, TODAY);
    expect(b.total).toBe(2640);
    expect(b.date).toBe('2026-11-22');
    expect(b.merchant).toBe('好味道海鲜楼');
  });
  it('total and amount in separate OCR blocks, matched by position', () => {
    const lines: OcrLine[] = [
      { text: 'KEDAI RUNCIT AH SENG', frame: { left: 10, top: 0, right: 300, bottom: 20 } },
      { text: '01/11/2026', frame: { left: 10, top: 30, right: 120, bottom: 50 } },
      { text: 'SUBTOTAL', frame: { left: 10, top: 200, right: 100, bottom: 220 } },
      { text: 'TOTAL', frame: { left: 10, top: 230, right: 80, bottom: 250 } },
      { text: '8.50', frame: { left: 250, top: 201, right: 300, bottom: 221 } },
      { text: '8.50', frame: { left: 250, top: 232, right: 300, bottom: 252 } },
      { text: '9.99', frame: { left: 250, top: 300, right: 300, bottom: 320 } },
    ];
    const b = findBill(lines, TODAY);
    expect(b.total).toBe(850);
    expect(b.confidence).toBe('high');
  });
  it('amount on the line after TOTAL (no positions)', () => {
    expect(findBill('KEDAI A\n03/11/2026\nTOTAL\nRM 7.20\nCASH 10.00', TODAY).total).toBe(720);
  });
  it('no TOTAL word: largest amount at the bottom, low confidence', () => {
    const b = findBill('WARUNG MAK TEH\n05/11/2026\nnasi campur 9.00\nair 2.00\n11.00', TODAY);
    expect(b.total).toBe(1100);
    expect(b.confidence).toBe('low');
    expect(b.notes.join(' ')).toMatch(/TOTAL/);
  });
  it('nothing that looks like money', () => {
    const b = findBill('Hello world\nno numbers here', TODAY);
    expect(b.total).toBeNull();
    expect(b.confidence).toBe('low');
  });
  it('two different totals is low confidence', () => {
    const b = findBill('SHOP X\n10/11/2026\nTOTAL 12.00\nTOTAL 15.00', TODAY);
    expect(b.confidence).toBe('low');
  });
});

describe('bill finder: dates, times, shop', () => {
  it('day first, month-first only when day-first is impossible', () => {
    expect(findDate('05/11/2026', TODAY)).toBe('2026-11-05');
    expect(findDate('11/23/2026', TODAY)).toBe('2026-11-23');
    expect(findDate('12-NOV-26', TODAY)).toBe('2026-11-12');
    expect(findDate('Nov 12, 2026', TODAY)).toBe('2026-11-12');
  });
  it('rejects future and very old dates', () => {
    expect(findDate('30/12/2026', TODAY)).toBeNull();
    expect(findDate('01/01/2019', TODAY)).toBeNull();
  });
  it('times: 24h, AM/PM, and not money', () => {
    expect(findTime('1:45 PM')).toBe('13:45');
    expect(findTime('12:05am')).toBe('00:05');
    expect(findTime('TOTAL 16.96')).toBeNull();
  });
  it('skips registration, address and phone lines for the shop name', () => {
    expect(findMerchant(['TAX INVOICE', '(1234567-X)', 'TEL 03-1234 5678', 'Mr DIY (M) Sdn Bhd'])).toBe('Mr DIY');
  });
});

describe('bill finder: screenshots and auto-add', () => {
  it('a transaction list is flagged for AI', () => {
    const b = findBill(SCREENSHOT, TODAY);
    expect(b.looksLikeList).toBe(true);
    expect(b.confidence).toBe('low');
  });
  it('auto-add only for a clear bill from a known shop', () => {
    const b = findBill(MAMAK, TODAY);
    const memory = new Map([['restoran ali maju', 'food']]);
    const known = billDraft(b, TODAY, memory);
    expect(known.draft).toMatchObject({ type: 'expense', amount: 1696, date: '2026-11-12', categoryId: 'food' });
    expect(sureEnough(b, known.known)).toBe(true);
    const unknown = billDraft(b, TODAY, new Map());
    expect(sureEnough(b, unknown.known)).toBe(false);
    expect(sureEnough(findBill('WARUNG\n11.00', TODAY), true)).toBe(false);
  });
});
