// Advanced import: reading an AI's JSON reply into import rows, trips and balances.
import { describe, expect, it } from 'vitest';
import { accountTypeOf, extractJson, parseAiImport, PROMPT } from './aiImport';
import { planImport } from './importer';

const reply = `Here you go:
\`\`\`json
{
  "source": "Maybank",
  "period": { "start": "2026-10-01", "end": "2026-10-31" },
  "trips": [{ "name": "Penang Trip", "startDate": "2026-10-10", "endDate": "2026-10-12" }],
  "transactions": [
    { "date": "2026-10-02", "time": "13:45", "type": "expense", "description": "TESCO KLANG 0012", "amount": -54.3, "currency": "MYR", "category": "Groceries", "account": "Maybank Savings", "to_account": null, "note": null, "trip": null },
    { "date": "2026-10-05", "type": "income", "description": null, "amount": 4000, "currency": "MYR", "category": "Salary", "account": "Maybank Savings", "trip": null },
    { "date": "2026-10-06", "type": "transfer", "description": "Reload", "amount": 100, "currency": "MYR", "category": "?", "account": "Maybank Savings", "to_account": "Touch 'n Go eWallet" },
    { "date": "2026-10-11", "description": "Hotel Jen", "amount": "-320.00", "currency": "RM", "category": "hotel", "account": "Unknown", "trip": "Penang Trip" },
    { "date": "2026-10-12", "description": "Sushi", "amount": -5000, "currency": "JPY", "category": "restaurant", "account": "Unknown" },
    { "date": "2026-13-01", "description": "Bad", "amount": -1, "currency": "MYR" },
    { "date": "2026-10-13", "type": "transfer", "amount": 50, "currency": "MYR", "account": "Maybank Savings", "to_account": null }
  ],
  "accounts": [
    { "name": "Maybank Savings", "type": "Cash", "balance": 1234.5, "currency": "MYR", "as_of": "2026-10-31" },
    { "name": "Maybank Visa", "type": "Credit Card", "balance": 800, "currency": "MYR", "as_of": null },
    { "name": "EPF", "type": "Illiquid Assets", "balance": 50000, "currency": "MYR", "as_of": "2026-09-30" }
  ]
}
\`\`\``;

describe('extractJson', () => {
  it('reads a fenced block with chatter around it', () => {
    expect((extractJson(reply) as { source: string }).source).toBe('Maybank');
  });
  it('reads bare JSON', () => {
    expect(extractJson('{"transactions":[]}')).toEqual({ transactions: [] });
  });
  it('explains a cut-off reply', () => {
    expect(() => extractJson('```json\n{"transactions":[{"date":"2026-')).toThrow(/continue/);
    expect(() => extractJson('')).toThrow(/empty/);
    expect(() => extractJson('hello')).toThrow(/JSON reply/);
  });
});

describe('parseAiImport', () => {
  const out = parseAiImport(extractJson(reply), { today: '2026-11-25' });

  it('turns transactions into import rows', () => {
    expect(out.source).toBe('Maybank');
    expect(out.rows).toHaveLength(4);
    expect(out.rows[0]).toMatchObject({ type: 'expense', amount: 5430, date: '2026-10-02', time: '13:45', category: ['Groceries'], account: 'Maybank Savings' });
    expect(out.rows[0].merchant.toLowerCase()).toContain('tesco');
    expect(out.rows[1]).toMatchObject({ type: 'income', amount: 400000, merchant: '', category: ['Salary'] });
    expect(out.rows[2]).toMatchObject({ type: 'transfer', amount: 10000, toAccount: "Touch 'n Go eWallet", category: null });
    expect(out.rows[3]).toMatchObject({ type: 'expense', amount: 32000, account: null, trip: 'Penang Trip' });
  });

  it('leaves out non-RM items and lists bad rows', () => {
    expect(out.foreign).toEqual({ count: 1, currencies: ['JPY'] });
    expect(out.problems.map((p) => p.line)).toEqual([6, 7]);
  });

  it('reads trips and balances with ledger signs', () => {
    expect(out.trips).toEqual([{ name: 'Penang Trip', start: '2026-10-10', end: '2026-10-12' }]);
    expect(out.balances).toEqual([
      { name: 'Maybank Savings', type: 'bank', balance: 123450, asOf: '2026-10-31', note: null },
      { name: 'Maybank Visa', type: 'credit', balance: -80000, asOf: '2026-10-31', note: null },
      { name: 'EPF', type: 'asset', balance: 5000000, asOf: '2026-09-30', note: null },
    ]);
  });

  it('infers a trip that only appears on transactions', () => {
    const r = parseAiImport({
      transactions: [
        { date: '2026-05-03', amount: -10, trip: 'Tokyo' },
        { date: '2026-05-01', amount: -10, trip: 'tokyo' },
      ],
    });
    expect(r.trips).toEqual([{ name: 'Tokyo', start: '2026-05-01', end: '2026-05-03' }]);
  });

  it('refuses future dates and replies with nothing in them', () => {
    expect(parseAiImport({ transactions: [{ date: '2027-01-01', amount: -1 }] }, { today: '2026-11-25' }).problems[0].message).toMatch(/future/);
    expect(() => parseAiImport({ transactions: [], accounts: [] })).toThrow(/No transactions/);
    expect(() => parseAiImport([])).toThrow();
  });

  it('feeds planImport: default account, trips carried through', () => {
    const plan = planImport(out.rows, { categories: [], accounts: [{ id: 'mb', name: 'maybank savings' }], existing: [] }, { defaultAccountId: 'mb', createMissing: true, skipDuplicates: true });
    expect(plan.txns).toHaveLength(4);
    expect(plan.txns[3]).toMatchObject({ account: { id: 'mb' }, trip: 'Penang Trip' });
    expect(plan.newAccounts.map((a) => a.name)).toEqual(["Touch 'n Go eWallet"]);
  });
});

describe('accountTypeOf', () => {
  it('maps other apps’ labels and wallet names', () => {
    expect(accountTypeOf('Pay Later')).toBe('credit');
    expect(accountTypeOf('Car Loan')).toBe('loan');
    expect(accountTypeOf('Mortgage')).toBe('loan');
    expect(accountTypeOf('Investments')).toBe('investment');
    expect(accountTypeOf('ewallet')).toBe('ewallet');
    expect(accountTypeOf('Cash', "Touch 'n Go eWallet")).toBe('ewallet');
    expect(accountTypeOf('Cash', 'Cash')).toBe('cash');
    expect(accountTypeOf('Cash', 'CIMB Current')).toBe('bank');
    expect(accountTypeOf('cash', 'Pocket money')).toBe('cash');
    expect(accountTypeOf('cash', 'My Wallet')).toBe('cash');
    expect(accountTypeOf('Debit card', 'Maybank Debit')).toBe('bank');
    expect(accountTypeOf('Credit card', 'CIMB Visa')).toBe('credit');
  });
});

it('prompt asks for JSON only and RM default', () => {
  expect(PROMPT).toMatch(/ONLY one JSON code block/);
  expect(PROMPT).toMatch(/"MYR" if not stated/);
});
