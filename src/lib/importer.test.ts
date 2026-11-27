// CSV / Excel import: parsing, column guessing, values, rows -> transactions, names -> ids.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readSheet } from 'read-excel-file/universal';
import {
  buildImport,
  categoryPath,
  guessMapping,
  parseAmountCell,
  parseCsv,
  parseDateCell,
  parseTypeCell,
  planImport,
  type CatRef,
  type Mapping,
} from './importer';
import { toCsv } from './csv';

describe('CSV parsing', () => {
  it('quotes, escaped quotes, newlines in cells, CRLF, BOM', () => {
    const rows = parseCsv('﻿Date,Merchant,Note\r\n2026-11-01,"Ali, Restoran","said ""hi""\nthen left"\r\n');
    expect(rows).toEqual([
      ['Date', 'Merchant', 'Note'],
      ['2026-11-01', 'Ali, Restoran', 'said "hi"\nthen left'],
    ]);
  });
  it('semicolon and tab separated files; blank lines dropped', () => {
    expect(parseCsv('a;b\n1;2\n\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it("round-trips MoneyRecord's own CSV export", () => {
    const csv = toCsv(['Date', 'Time', 'Type', 'Amount', 'Currency', 'Account', 'To account', 'Category', 'Merchant', 'Note', 'Source'], [
      ['2026-11-12', '13:45', 'expense', -16.96, 'MYR', 'Cash', '', 'Food & Drinks', 'Restoran Ali', 'with "Ali"', 'receipt'],
      ['2026-11-13', '', 'transfer', 100, 'MYR', 'Maybank', 'TNG', '', '', '', 'manual'],
      ['2026-11-14', '', 'income', 4000, 'MYR', 'Maybank', '', 'Salary', '', '', 'manual'],
    ]);
    const rows = parseCsv(csv);
    const map = guessMapping(rows[0]);
    expect(map).toMatchObject({ date: 0, time: 1, type: 2, amount: 3, account: 5, toAccount: 6, category: 7, merchant: 8, note: 9 });
    const out = buildImport(rows.slice(1), map, { dateFormat: 'auto', negativeIsExpense: true });
    expect(out.problems).toEqual([]);
    expect(out.rows.map((r) => [r.type, r.amount, r.account, r.toAccount, r.category])).toEqual([
      ['expense', 1696, 'Cash', null, ['Food & Drinks']],
      ['transfer', 10000, 'Maybank', 'TNG', null],
      ['income', 400000, 'Maybank', null, ['Salary']],
    ]);
    expect(out.rows[0].time).toBe('13:45');
    expect(out.rows[0].note).toBe('with "Ali"');
  });
});

describe('column guessing', () => {
  it('bank style Debit / Credit columns', () => {
    const m = guessMapping(['Posting Date', 'Transaction Description', 'Debit', 'Credit', 'Balance']);
    expect(m).toMatchObject({ date: 0, merchant: 1, out: 2, in: 3, amount: null });
  });
  it('other money apps', () => {
    expect(guessMapping(['Date', 'Category', 'Amount', 'Note', 'Wallet'])).toMatchObject({ date: 0, category: 1, amount: 2, note: 3, account: 4 });
    expect(guessMapping(['Tarikh', 'Keterangan', 'Jumlah', 'Kategori'])).toMatchObject({ date: 0, merchant: 1, amount: 2, category: 3 });
  });
});

describe('values', () => {
  it('dates: D/M/Y by default, Y-M-D, month names, Excel numbers and Date cells', () => {
    expect(parseDateCell('05/11/2026', 'dmy')).toEqual({ date: '2026-11-05', time: null });
    expect(parseDateCell('11/05/2026', 'mdy')).toEqual({ date: '2026-11-05', time: null });
    expect(parseDateCell('2026-11-05 13:45:10', 'dmy')).toEqual({ date: '2026-11-05', time: '13:45' });
    expect(parseDateCell('5 Nov 2026', 'dmy')?.date).toBe('2026-11-05');
    expect(parseDateCell('Nov 5, 2026', 'dmy')?.date).toBe('2026-11-05');
    expect(parseDateCell('5-Ogos-26', 'dmy')?.date).toBe('2026-08-05');
    expect(parseDateCell(46331, 'dmy')?.date).toBe('2026-11-05');
    expect(parseDateCell(new Date(Date.UTC(2026, 10, 5)), 'dmy')).toEqual({ date: '2026-11-05', time: null });
    expect(parseDateCell('31/02/2026', 'dmy')).toBeNull();
    expect(parseDateCell('soon', 'dmy')).toBeNull();
  });
  it('amounts: RM, commas, minus, brackets, trailing minus, DR / CR', () => {
    expect(parseAmountCell('RM 1,250.50')).toBe(125050);
    expect(parseAmountCell('-12.50')).toBe(-1250);
    expect(parseAmountCell('(12.50)')).toBe(-1250);
    expect(parseAmountCell('12.50-')).toBe(-1250);
    expect(parseAmountCell('12.50 DR')).toBe(-1250);
    expect(parseAmountCell('12.50 CR')).toBe(1250);
    expect(parseAmountCell(-3.2)).toBe(-320);
    expect(parseAmountCell('')).toBeNull();
    expect(parseAmountCell('abc')).toBeNull();
  });
  it('types and category paths', () => {
    expect(parseTypeCell('Expense')).toBe('expense');
    expect(parseTypeCell('DR')).toBe('expense');
    expect(parseTypeCell('Income')).toBe('income');
    expect(parseTypeCell('Transfer')).toBe('transfer');
    expect(parseTypeCell('???')).toBeNull();
    expect(categoryPath('Transport > Petrol')).toEqual(['Transport', 'Petrol']);
    expect(categoryPath('Transport: Petrol')).toEqual(['Transport', 'Petrol']);
    expect(categoryPath('Grab / e-hailing')).toEqual(['Grab / e-hailing']);
  });
});

describe('rows -> transactions', () => {
  const header = ['Date', 'Description', 'Amount'];
  const map = guessMapping(header);
  it('minus = expense, plus = income; or every row an expense', () => {
    const rows = [['01/11/2026', 'Kopi', '-4.50'], ['02/11/2026', 'Salary', '4000']];
    expect(buildImport(rows, map, { dateFormat: 'auto', negativeIsExpense: true }).rows.map((r) => r.type)).toEqual(['expense', 'income']);
    expect(buildImport([['01/11/2026', 'Kopi', '4.50']], map, { dateFormat: 'auto', negativeIsExpense: false }).rows[0].type).toBe('expense');
  });
  it('Debit / Credit columns set the type', () => {
    const m = guessMapping(['Date', 'Description', 'Debit', 'Credit']);
    const out = buildImport([['01/11/2026', 'Grab', '18.20', ''], ['02/11/2026', 'Refund', '', '5.00']], m, { dateFormat: 'auto', negativeIsExpense: true });
    expect(out.rows.map((r) => [r.type, r.amount])).toEqual([['expense', 1820], ['income', 500]]);
  });
  it('detects month-first files from the dates', () => {
    const out = buildImport([['11/23/2026', 'A', '-1'], ['11/05/2026', 'B', '-1']], map, { dateFormat: 'auto', negativeIsExpense: true });
    expect(out.rows.map((r) => r.date)).toEqual(['2026-11-23', '2026-11-05']);
  });
  it('reports bad rows with their line number and keeps the rest', () => {
    const out = buildImport([['bad date', 'A', '-1'], ['01/11/2026', 'B', ''], ['01/11/2026', 'C', '-2']], map, { dateFormat: 'auto', negativeIsExpense: true });
    expect(out.problems.map((p) => p.line)).toEqual([2, 3]);
    expect(out.rows).toHaveLength(1);
  });
  it('needs a date and an amount column', () => {
    const none = { ...map, amount: null } as Mapping;
    expect(buildImport([['01/11/2026', 'A', '1']], none, { dateFormat: 'auto', negativeIsExpense: true }).problems[0].message).toMatch(/amount/);
  });
});

describe('names -> ids', () => {
  const categories: CatRef[] = [
    { id: 'food', name: 'Food & Drinks', parent_id: null, kind: 'expense' },
    { id: 'transport', name: 'Transport', parent_id: null, kind: 'expense' },
    { id: 'petrol', name: 'Petrol', parent_id: 'transport', kind: 'expense' },
    { id: 'salary', name: 'Salary', parent_id: null, kind: 'income' },
  ];
  const accounts = [{ id: 'cash', name: 'Cash' }, { id: 'mbb', name: 'Maybank' }];
  const row = (over: object) => ({ line: 2, type: 'expense' as const, amount: 1000, date: '2026-11-01', time: null, merchant: 'Shop', note: null, category: null, account: null, toAccount: null, ...over });

  it('matches existing names (any case), creates missing ones once', () => {
    const plan = planImport(
      [
        row({ category: ['food & drinks'], account: 'maybank' }),
        row({ line: 3, category: ['Transport', 'Petrol'] }),
        row({ line: 4, category: ['Hobbies'], account: 'CIMB card' }),
        row({ line: 5, category: ['Hobbies'], account: 'cimb card' }),
        row({ line: 6, category: ['Transport', 'Parking'] }),
      ],
      { categories, accounts, existing: [] },
      { defaultAccountId: 'cash', createMissing: true, skipDuplicates: true },
    );
    expect(plan.txns.map((t) => t.category)).toEqual([{ id: 'food' }, { id: 'petrol' }, { key: 'cat:expense:hobbies' }, { key: 'cat:expense:hobbies' }, { key: 'cat:expense:transport>parking' }]);
    expect(plan.txns.map((t) => t.account)).toEqual([{ id: 'mbb' }, { id: 'cash' }, { key: 'acc:cimb card' }, { key: 'acc:cimb card' }, { id: 'cash' }]);
    expect(plan.newAccounts).toEqual([{ key: 'acc:cimb card', name: 'CIMB card' }]);
    expect(plan.newCategories).toEqual([
      { key: 'cat:expense:hobbies', name: 'Hobbies', kind: 'expense', parent: null },
      { key: 'cat:expense:transport>parking', name: 'Parking', kind: 'expense', parent: { id: 'transport' } },
    ]);
  });
  it('without "create missing": unknown category is blank, unknown account uses the default', () => {
    const plan = planImport([row({ category: ['Hobbies'], account: 'Unknown' })], { categories, accounts, existing: [] }, { defaultAccountId: 'cash', createMissing: false, skipDuplicates: true });
    expect(plan.txns[0]).toMatchObject({ category: null, account: { id: 'cash' } });
    expect(plan.newAccounts).toEqual([]);
  });
  it('income rows only match income categories', () => {
    const plan = planImport([row({ type: 'income', category: ['Salary'] })], { categories, accounts, existing: [] }, { defaultAccountId: 'cash', createMissing: true, skipDuplicates: true });
    expect(plan.txns[0].category).toEqual({ id: 'salary' });
  });
  it('skips rows already in the app (same amount, day and shop)', () => {
    const plan = planImport(
      [row({ merchant: 'Restoran Ali' }), row({ line: 3, merchant: 'Restoran Ali', amount: 999 })],
      { categories, accounts, existing: [{ id: 'x', amount: 1000, date: '2026-11-01', merchantKey: 'restoran ali' }] },
      { defaultAccountId: 'cash', createMissing: true, skipDuplicates: true },
    );
    expect(plan.duplicates).toBe(1);
    expect(plan.txns.map((t) => t.amount)).toEqual([999]);
  });
  it('a transfer needs both accounts', () => {
    const plan = planImport([row({ type: 'transfer', account: 'Maybank', toAccount: 'Nowhere' })], { categories, accounts, existing: [] }, { defaultAccountId: 'cash', createMissing: false, skipDuplicates: true });
    expect(plan.problems[0].message).toMatch(/Nowhere/);
    const ok = planImport([row({ type: 'transfer', account: 'Maybank', toAccount: 'cash' })], { categories, accounts, existing: [] }, { defaultAccountId: 'cash', createMissing: false, skipDuplicates: true });
    expect(ok.txns[0]).toMatchObject({ account: { id: 'mbb' }, toAccount: { id: 'cash' }, category: null });
  });
});

describe('Excel (.xlsx)', () => {
  // A minimal workbook: shared strings, a number, a date number (Excel serial) with a date style.
  const xlsx = () =>
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      ),
      'xl/workbook.xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      ),
      'xl/styles.xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>',
      ),
      'xl/sharedStrings.xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="5" uniqueCount="5"><si><t>Date</t></si><si><t>Description</t></si><si><t>Amount</t></si><si><t>Kopi</t></si><si><t>Petrol</t></si></sst>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
          '<row r="2"><c r="A2" s="1"><v>46331</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"><v>-4.5</v></c></row>' +
          '<row r="3"><c r="A3" s="1"><v>46332</v></c><c r="B3" t="s"><v>4</v></c><c r="C3"><v>-60</v></c></row>' +
          '</sheetData></worksheet>',
      ),
    });

  it('reads a workbook and imports its rows', async () => {
    const bytes = xlsx();
    const data = (await readSheet(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) as any[][];
    expect(data[0]).toEqual(['Date', 'Description', 'Amount']);
    const out = buildImport(data.slice(1), guessMapping(data[0]), { dateFormat: 'auto', negativeIsExpense: true });
    expect(out.problems).toEqual([]);
    expect(out.rows.map((r) => [r.date, r.merchant, r.type, r.amount])).toEqual([
      ['2026-11-05', 'Kopi', 'expense', 450],
      ['2026-11-06', 'Petrol', 'expense', 6000],
    ]);
  });
});
