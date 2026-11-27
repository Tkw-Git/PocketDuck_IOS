// Fix round 4 (emulator): the same receipt read through Gallery and through the ML Kit document scanner.
import { describe, expect, it } from 'vitest';
import { findBill, notAutoAddedBecause, sortOcrLines, sureEnough, type OcrLine } from './billFinder';
import { GALLERY_MAMAK, KOPITIAM_COMMA, SCANNER_MAMAK, TNG_DETAILS, TNG_HISTORY, TNG_TRANSFERRED } from './__fixtures__/emulatorOcr';

const TODAY = '2026-11-24';
const toLines = (rows: [string, number, number, number, number][]): OcrLine[] =>
  sortOcrLines(rows.map(([text, left, top, right, bottom]) => ({ text, frame: { left, top, right, bottom } })));

describe('document scanner page (slightly tilted)', () => {
  it('Gallery image: RM 23.55, high', () => {
    const b = findBill(toLines(GALLERY_MAMAK), TODAY);
    expect(b).toMatchObject({ total: 2355, date: '2026-11-22', time: '21:47', merchant: 'Restoran Nasi Kandar Pelita', confidence: 'high' });
  });
  it('scanner image: TOTAL and 23.55 are 18 px apart (more than half a line) and still pair up', () => {
    const b = findBill(toLines(SCANNER_MAMAK), TODAY);
    expect(b).toMatchObject({ total: 2355, date: '2026-11-22', merchant: 'Restoran Nasi Kandar Pelita', confidence: 'high' });
    expect(b.notes).toEqual([]);
  });
  it('an amount on the next printed row is not taken for TOTAL', () => {
    const lines: OcrLine[] = [
      { text: 'KEDAI A', frame: { left: 10, top: 0, right: 200, bottom: 28 } },
      { text: '20/11/2026', frame: { left: 10, top: 40, right: 200, bottom: 68 } },
      { text: 'TOTAL', frame: { left: 10, top: 100, right: 100, bottom: 128 } },
      { text: 'Cash', frame: { left: 10, top: 140, right: 80, bottom: 168 } },
      { text: '50.00', frame: { left: 400, top: 142, right: 480, bottom: 170 } },
    ];
    expect(findBill(lines, TODAY).total).not.toBe(5000);
  });
});

describe('why a shared bill was not added automatically', () => {
  const sure = findBill(toLines(GALLERY_MAMAK), TODAY);
  it('first time at a shop: says to pick a category once', () => {
    expect(sureEnough(sure, false)).toBe(false);
    expect(notAutoAddedBecause(sure, false)).toMatch(/first time at this shop/);
  });
  it('known shop: no message (it is added)', () => {
    expect(notAutoAddedBecause(sure, true)).toBeNull();
  });
  it('unsure amount: says to check', () => {
    expect(notAutoAddedBecause({ ...sure, confidence: 'low' }, true)).toMatch(/needs a check/);
  });
});

describe('OCR read the decimal point as a comma', () => {
  it('"TOTAL  RM 14,40" is RM 14.40', () => {
    expect(findBill(toLines(KOPITIAM_COMMA), TODAY)).toMatchObject({ total: 1440, merchant: 'Kopitiam Kim Lian Kee', date: '2026-11-21', confidence: 'high' });
  });
  it('a thousands comma without decimals is still not an amount', () => {
    expect(findBill('KEDAI A\n20/11/2026\nTOTAL 1,250', TODAY).total).not.toBe(125);
  });
});

describe("Touch 'n Go eWallet screenshots (Tkw's own, names replaced)", () => {
  it('Details page: amount, "Transfer To" person, date and time from Date/Time (not the status-bar clock)', () => {
    expect(findBill(toLines(TNG_DETAILS), TODAY)).toMatchObject({ total: 1172, merchant: 'Muhammad Hafiz Bin Abdullah', date: '2026-11-23', time: '14:15', confidence: 'high', looksLikeList: false });
  });
  it('"Transferred" page: RM 0.01 to the Receiver', () => {
    expect(findBill(toLines(TNG_TRANSFERRED), TODAY)).toMatchObject({ total: 1, merchant: 'Tan Mei Ling', date: '2026-11-24', time: '12:08', confidence: 'high' });
  });
  it('Activity list: a transaction history, so AI reads the rows', () => {
    expect(findBill(toLines(TNG_HISTORY), TODAY)).toMatchObject({ looksLikeList: true, total: null, confidence: 'low' });
  });
});
