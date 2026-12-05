// Runs the real migration SQL against an in-memory SQLite (node:sqlite) to check the V2 repairs.
import { describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { DEFAULT_CATEGORIES, MIGRATIONS, SCHEMA_VERSION, balanceSql, nativeBalanceSql } from './schema';
import { clearUserRecords, LOCAL_DATA_TABLES } from './repo';

vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));

const T = '2026-11-24T00:00:00.000Z';

describe('migration V2 (fix round 1)', () => {
  it('moves gold to metal:XAU, leaves a real GOLD stock alone, and flattens 3-level categories', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
    const db = new DatabaseSync(':memory:');
    db.exec(MIGRATIONS[0]);
    const h = db.prepare('INSERT INTO holdings (id,account_id,asset_class,symbol,created_at,updated_at) VALUES (?,?,?,?,?,?)');
    h.run('h1', 'inv', 'gold', 'GOLD', T, T);
    h.run('h2', 'inv', 'stock', 'GOLD', T, T); // NYSE Gold.com stock
    db.prepare("INSERT INTO price_cache (symbol,price,currency,price_myr,as_of) VALUES ('GOLD',480,'MYR',480,?)").run(T);
    const c = db.prepare('INSERT INTO categories (id,name,parent_id,kind,created_at,updated_at) VALUES (?,?,?,?,?,?)');
    c.run('food', 'Food & Drinks', null, 'expense', T, T);
    c.run('transport', 'Transport', 'food', 'expense', T, T); // the C4 bug state
    c.run('petrol', 'Petrol', 'transport', 'expense', T, T);
    c.run('mamak', 'Mamak', 'food', 'expense', T, T);

    db.exec(MIGRATIONS[1]);

    const sym = (id: string) => (db.prepare('SELECT symbol FROM holdings WHERE id = ?').get(id) as { symbol: string }).symbol;
    expect(sym('h1')).toBe('metal:XAU');
    expect(sym('h2')).toBe('GOLD');
    expect(db.prepare("SELECT COUNT(*) AS n FROM price_cache WHERE symbol = 'GOLD'").get()).toEqual({ n: 0 });
    const parent = (id: string) => (db.prepare('SELECT parent_id FROM categories WHERE id = ?').get(id) as { parent_id: string | null }).parent_id;
    expect(parent('transport')).toBeNull();
    expect(parent('petrol')).toBe('transport');
    expect(parent('mamak')).toBe('food');
  });
});

describe('migration V3 (v2 features)', () => {
  const setup = () => {
    const db = new DatabaseSync(':memory:');
    db.exec(MIGRATIONS[0]);
    db.exec(MIGRATIONS[1]);
    const a = db.prepare('INSERT INTO accounts (id,name,type,opening_balance,created_at,updated_at) VALUES (?,?,?,?,?,?)');
    a.run('mbb', 'Maybank', 'bank', 100000, T, T);
    a.run('tng', 'TNG', 'ewallet', 0, T, T);
    const t = db.prepare('INSERT INTO transactions (id,type,amount,account_id,to_account_id,category_id,date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
    t.run('t1', 'expense', 2350, 'mbb', null, 'food', '2026-11-20', T, T);
    t.run('t2', 'income', 500000, 'mbb', null, 'salary', '2026-11-01', T, T);
    t.run('t3', 'transfer', 5000, 'mbb', 'tng', null, '2026-11-21', T, T);
    return { db, t };
  };
  const balances = (db: DatabaseSync) =>
    Object.fromEntries((db.prepare(balanceSql(false)).all() as { id: string; bal: number }[]).map((r) => [r.id, r.bal]));

  it('keeps v2 data and balances, and adds the new columns and tables', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(3);
    const { db } = setup();
    const before = balances(db);
    db.exec(MIGRATIONS[2]);
    expect(balances(db)).toEqual(before);
    expect(before).toEqual({ mbb: 100000 - 2350 + 500000 - 5000, tng: 5000 });
    const cols = (db.prepare('PRAGMA table_info(transactions)').all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['trip_id', 'orig_amount', 'orig_currency', 'fx_rate', 'split_id']));
    const row = db.prepare("SELECT trip_id, orig_currency FROM transactions WHERE id = 't1'").get();
    expect(row).toEqual({ trip_id: null, orig_currency: null });
    for (const table of ['people', 'splits', 'split_shares', 'debts', 'trips', 'goals', 'goal_entries', 'notif_apps', 'notif_log', 'scan_jobs']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });

  it('counts lend as money out and settle as money in, and leaves monthly spend and income alone', () => {
    const { db, t } = setup();
    db.exec(MIGRATIONS[2]);
    t.run('t4', 'lend', 9000, 'mbb', null, null, '2026-11-24', T, T); // paid RM90 for three friends
    t.run('t5', 'settle', 3000, 'mbb', null, null, '2026-11-25', T, T); // one paid back RM30
    expect(balances(db).mbb).toBe(100000 - 2350 + 500000 - 5000 - 9000 + 3000);
    const month = db
      .prepare(
        "SELECT SUM(CASE WHEN type='income' THEN amount END) AS income, SUM(CASE WHEN type='expense' THEN amount END) AS expense FROM transactions WHERE deleted_at IS NULL AND substr(date,1,7) = '2026-11'",
      )
      .get();
    expect(month).toEqual({ income: 500000, expense: 2350 });
  });

  it('dated balances ignore later lend/settle', () => {
    const { db, t } = setup();
    db.exec(MIGRATIONS[2]);
    t.run('t4', 'lend', 9000, 'mbb', null, null, '2026-11-24', T, T);
    const rows = db.prepare(balanceSql(true)).all('2026-11-23', '2026-11-23') as { id: string; bal: number }[];
    expect(rows.find((r) => r.id === 'mbb')?.bal).toBe(100000 - 2350 + 500000 - 5000);
  });
});

describe('migration V4 (repeating records)', () => {
  it('adds the recurring table and transactions.recurring_id on existing data', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(4);
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.slice(0, 3)) db.exec(m);
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance,created_at,updated_at) VALUES ('mbb','Maybank','bank',0,?,?)").run(T, T);
    db.prepare("INSERT INTO transactions (id,type,amount,account_id,date,created_at,updated_at) VALUES ('s1','income',350000,'mbb','2026-10-25',?,?)").run(T, T);
    db.exec(MIGRATIONS[3]);
    expect(db.prepare("SELECT recurring_id FROM transactions WHERE id='s1'").get()).toEqual({ recurring_id: null });
    expect(db.prepare('SELECT COUNT(*) AS n FROM recurring').get()).toEqual({ n: 0 });
  });
});

describe('migration V5 (account cards, balance adjustments)', () => {
  it('adds provider/logo columns, sets auto colour, and counts adjust rows signed', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(5);
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.slice(0, 4)) db.exec(m);
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance,color,created_at,updated_at) VALUES ('mbb','Maybank','bank',10000,'#1F7A5A',?,?)").run(T, T);
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance,color,created_at,updated_at) VALUES ('cimb','CIMB','bank',0,'#7E57C2',?,?)").run(T, T);
    db.exec(MIGRATIONS[4]);
    expect(db.prepare("SELECT provider, logo_uri, color FROM accounts WHERE id='mbb'").get()).toEqual({ provider: null, logo_uri: null, color: 'auto' });
    // A colour the user picked is kept.
    expect(db.prepare("SELECT color FROM accounts WHERE id='cimb'").get()).toEqual({ color: '#7E57C2' });
    db.prepare("INSERT INTO transactions (id,type,amount,account_id,date,created_at,updated_at) VALUES ('e1','expense',2500,'mbb','2026-11-01',?,?)").run(T, T);
    db.prepare("INSERT INTO transactions (id,type,amount,account_id,date,created_at,updated_at) VALUES ('a1','adjust',-1500,'mbb','2026-11-02',?,?)").run(T, T);
    db.prepare("INSERT INTO transactions (id,type,amount,account_id,date,created_at,updated_at) VALUES ('a2','adjust',400,'mbb','2026-11-03',?,?)").run(T, T);
    const bal = (asOf?: string) => (db.prepare(balanceSql(!!asOf)).all(...(asOf ? [asOf, asOf] : [])) as { id: string; bal: number }[]).find((r) => r.id === 'mbb')!.bal;
    expect(bal()).toBe(10000 - 2500 - 1500 + 400);
    expect(bal('2026-11-02')).toBe(10000 - 2500 - 1500);
  });
});

describe('migration V6 (bank notification sources)', () => {
  it('keeps existing choices and supports two accounts using the same banking app', () => {
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.slice(0, 5)) db.exec(m);
    const insert = 'INSERT INTO notif_apps (package,label,enabled,account_id,created_at,updated_at) VALUES (?,?,?,?,?,?)';
    db.prepare(insert).run('my.rytbank.app', 'Ryt Bank', 1, 'ryt-savings', T, T);
    db.prepare(insert).run('com.maybank2u.life', 'MAE', 0, null, T, T);

    db.exec(MIGRATIONS[5]);

    db.prepare(insert).run('my.rytbank.app', 'Ryt Bank', 0, 'ryt-card', T, T);
    expect(db.prepare('SELECT account_id,enabled FROM notif_apps WHERE package = ? ORDER BY account_id').all('my.rytbank.app'))
      .toEqual([{ account_id: 'ryt-card', enabled: 0 }, { account_id: 'ryt-savings', enabled: 1 }]);
    expect(db.prepare('SELECT account_id,enabled FROM notif_apps WHERE package = ?').get('com.maybank2u.life'))
      .toEqual({ account_id: '', enabled: 0 });
  });
});

describe('migration V7 (currencies, one per account)', () => {
  it('keeps RM data and balances, and keeps a foreign account in its own currency', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(7);
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.slice(0, 6)) db.exec(m);
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance,created_at,updated_at) VALUES ('cash','Cash','cash',5000,?,?)").run(T, T);
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance,created_at,updated_at) VALUES ('mbb','Maybank','bank',100000,?,?)").run(T, T);
    const t = db.prepare('INSERT INTO transactions (id,type,amount,account_id,to_account_id,category_id,date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
    t.run('t1', 'expense', 1200, 'cash', null, 'food', '2026-11-20', T, T);
    t.run('t2', 'transfer', 5000, 'mbb', 'cash', null, '2026-11-21', T, T);
    const rm = () => Object.fromEntries((db.prepare(balanceSql(false)).all() as { id: string; bal: number }[]).map((r) => [r.id, r.bal]));
    const before = rm();

    db.exec(MIGRATIONS[6]);

    expect(rm()).toEqual(before);
    expect(db.prepare("SELECT currency FROM accounts WHERE id='cash'").get()).toEqual({ currency: 'MYR' });
    expect(db.prepare("SELECT currency, to_amount, to_currency FROM transactions WHERE id='t2'").get()).toEqual({ currency: 'MYR', to_amount: null, to_currency: null });
    // No foreign accounts yet: nothing for the own-currency query.
    expect(db.prepare(nativeBalanceSql(false)).all()).toEqual([]);

    // Cash CNY starts at CNY 10.00; RM 100 is changed into CNY 150; CNY 5 spent; one RM-only row (RM 3.10) from a repeat.
    db.prepare("INSERT INTO accounts (id,name,type,currency,opening_balance,created_at,updated_at) VALUES ('cny','Cash CNY','cash','CNY',1000,?,?)").run(T, T);
    db.prepare(
      `INSERT INTO transactions (id,type,amount,currency,account_id,to_account_id,date,to_amount,to_currency,created_at,updated_at)
       VALUES ('x1','transfer',10000,'MYR','cash','cny','2026-11-22',15000,'CNY',?,?)`,
    ).run(T, T);
    db.prepare(
      `INSERT INTO transactions (id,type,amount,currency,account_id,category_id,date,orig_amount,orig_currency,fx_rate,created_at,updated_at)
       VALUES ('x2','expense',310,'CNY','cny','food','2026-11-23',500,'CNY',0.62,?,?)`,
    ).run(T, T);
    db.prepare("INSERT INTO transactions (id,type,amount,account_id,category_id,date,created_at,updated_at) VALUES ('x3','expense',310,'cny','food','2026-11-24',?,?)").run(T, T);
    db.prepare(
      `INSERT INTO transactions (id,type,amount,currency,account_id,date,orig_amount,orig_currency,created_at,updated_at)
       VALUES ('x4','adjust',-62,'CNY','cny','2026-11-24',-100,'CNY',?,?)`,
    ).run(T, T);

    // The RM account loses RM 100; the CNY account moves in CNY only.
    expect(rm().cash).toBe(before.cash - 10000);
    expect(db.prepare(nativeBalanceSql(false)).all()).toEqual([{ id: 'cny', nat: 15000 - 500 - 100, rm: -310 }]);
    expect(db.prepare(nativeBalanceSql(true)).all('2026-11-22', '2026-11-22')).toEqual([{ id: 'cny', nat: 15000, rm: 0 }]);
    // Spending stays in RM for every account.
    expect(db.prepare("SELECT SUM(amount) AS s FROM transactions WHERE type='expense' AND deleted_at IS NULL").get()).toEqual({ s: 1200 + 310 + 310 });
  });
});

describe('migration V9 (trips by date)', () => {
  it('keeps what every trip counted: tagged spending inside it, and nothing else', () => {
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.slice(0, 8)) db.exec(m);
    const trip = db.prepare('INSERT INTO trips (id,name,start_date,end_date,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)');
    trip.run('jp', 'Japan', '2026-10-01', '2026-10-10', null, T, T);
    trip.run('osaka', 'Osaka', '2026-10-05', '2026-10-06', null, T, T); // inside Japan, shorter
    trip.run('old', 'Gone', '2026-09-01', '2026-09-03', T, T, T); // deleted
    const t = db.prepare('INSERT INTO transactions (id,type,amount,account_id,date,source,trip_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
    t.run('a', 'expense', 100, 'c', '2026-10-02', 'manual', 'jp', T, T); // counted; only Japan that day → by date
    t.run('b', 'expense', 100, 'c', '2026-10-05', 'manual', 'jp', T, T); // counted for Japan, but Osaka is shorter → kept
    t.run('c', 'expense', 100, 'c', '2026-10-03', 'import', null, T, T); // untagged import → kept off
    t.run('d', 'expense', 100, 'c', '2026-10-03', 'manual', null, T, T); // untagged, not imported → by date
    t.run('e', 'expense', 100, 'c', '2026-10-20', 'manual', 'jp', T, T); // tag outside the trip, no trip that day
    t.run('f', 'expense', 100, 'c', '2026-10-05', 'manual', 'old', T, T); // tag to a deleted trip, Osaka covers it
    t.run('g', 'income', 100, 'c', '2026-10-02', 'manual', 'jp', T, T); // trips count spending only
    t.run('h', 'expense', 100, 'c', '2026-10-06', 'manual', 'osaka', T, T); // counted; Japan covers it too → kept

    db.exec(MIGRATIONS[8]);

    const tags = Object.fromEntries((db.prepare('SELECT id, trip_id FROM transactions ORDER BY id').all() as { id: string; trip_id: string | null }[]).map((r) => [r.id, r.trip_id]));
    expect(tags).toEqual({ a: null, b: 'jp', c: '-', d: null, e: null, f: '-', g: null, h: 'osaka' });
  });
});

it('clears all user tables and restores the built-in categories only', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS) db.exec(migration);
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  expect(tables.map((table) => table.name).sort()).toEqual([...LOCAL_DATA_TABLES].sort());
  db.prepare('INSERT INTO settings (key,value) VALUES (?,?)').run('theme_mode', 'dark');
  db.prepare('INSERT INTO accounts (id,name,type,created_at,updated_at) VALUES (?,?,?,?,?)').run('ryt', 'Ryt', 'bank', T, T);
  db.prepare('INSERT INTO scan_jobs (id,batch_id,image_uri,created_at,updated_at) VALUES (?,?,?,?,?)').run('job', 'batch', 'receipt.jpg', T, T);
  db.prepare('INSERT INTO notif_log (id,package,posted_at,created_at,updated_at) VALUES (?,?,?,?,?)').run('alert', 'my.rytbank.app', T, T, T);
  const adapter = {
    async withTransactionAsync(run: () => Promise<void>) {
      db.exec('BEGIN');
      try {
        await run();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async execAsync(sql: string) { db.exec(sql); },
    async runAsync(sql: string, params: (string | number | null)[]) { db.prepare(sql).run(...params); },
  };

  await clearUserRecords(adapter as unknown as SQLiteDatabase);

  for (const table of LOCAL_DATA_TABLES) {
    expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: table === 'categories' ? DEFAULT_CATEGORIES.length : 0 });
  }
});
