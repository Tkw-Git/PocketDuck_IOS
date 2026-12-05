import type { SQLiteDatabase } from 'expo-sqlite';
import { GOLD_SYMBOL, LEGACY_GOLD_SYMBOL } from '../lib/marketdata';

// Every user table has created_at / updated_at / deleted_at (soft delete) so sync can be added later.
const STAMPS = `created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT`;

const V1 = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,                 -- cash|bank|ewallet|credit|loan|investment|asset
  asset_class TEXT,                   -- for type=asset: retirement|property|other
  currency TEXT NOT NULL DEFAULT 'MYR',
  opening_balance INTEGER NOT NULL DEFAULT 0,   -- cents; liabilities are negative
  icon TEXT NOT NULL DEFAULT 'wallet',
  color TEXT NOT NULL DEFAULT '#2F8F6B',
  credit_limit INTEGER,
  credit_statement_day INTEGER,
  credit_due_day INTEGER,
  interest_rate REAL,
  maturity_date TEXT,
  include_in_networth INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  ${STAMPS}
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  kind TEXT NOT NULL DEFAULT 'expense',  -- expense|income
  icon TEXT NOT NULL DEFAULT 'pricetag',
  color TEXT NOT NULL DEFAULT '#8A94A6',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  ${STAMPS}
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,                 -- expense|income|transfer
  amount INTEGER NOT NULL,            -- cents, always positive
  currency TEXT NOT NULL DEFAULT 'MYR',
  account_id TEXT NOT NULL,
  to_account_id TEXT,                 -- transfers only
  category_id TEXT,
  date TEXT NOT NULL,
  time TEXT,
  merchant TEXT NOT NULL DEFAULT '',
  merchant_key TEXT NOT NULL DEFAULT '',
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manual', -- manual|receipt|screenshot|investment|import
  receipt_id TEXT,
  ${STAMPS}
);
CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_txn_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_txn_merchant ON transactions(merchant_key);

CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY NOT NULL,
  image_uri TEXT,
  raw_json TEXT,
  merchant TEXT,
  subtotal INTEGER, service_charge INTEGER, tax INTEGER, discount INTEGER, total INTEGER,
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS receipt_items (
  id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL,
  name TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  amount INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${STAMPS}
);

-- Review queue: every scanned / imported draft waits here until the user confirms it.
CREATE TABLE IF NOT EXISTS suggested_txns (
  id TEXT PRIMARY KEY NOT NULL,
  batch_id TEXT NOT NULL,
  source TEXT NOT NULL,
  payload TEXT NOT NULL,              -- JSON DraftTxn (+ receipt info)
  status TEXT NOT NULL DEFAULT 'pending', -- pending|saved|dismissed
  duplicate_of TEXT,
  image_uri TEXT,
  ${STAMPS}
);

CREATE TABLE IF NOT EXISTS merchant_memory (
  merchant_key TEXT PRIMARY KEY NOT NULL,
  category_id TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS budgets (
  category_id TEXT PRIMARY KEY NOT NULL,  -- monthly template per category
  amount INTEGER NOT NULL,
  ${STAMPS}
);

CREATE TABLE IF NOT EXISTS holdings (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  asset_class TEXT NOT NULL,          -- stock|crypto|gold
  symbol TEXT NOT NULL,               -- Yahoo symbol (1155.KL, VOO), cg:<coingecko id>, GOLD
  name TEXT,
  exchange TEXT,
  quote_currency TEXT NOT NULL DEFAULT 'MYR',
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS holding_trades (
  id TEXT PRIMARY KEY NOT NULL,
  holding_id TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- opening|buy|sell|dividend
  qty REAL NOT NULL DEFAULT 0,
  price REAL NOT NULL,                -- quote currency per unit (dividend: total)
  fee REAL NOT NULL DEFAULT 0,
  fx_rate REAL NOT NULL DEFAULT 1,    -- quote -> MYR at trade time
  trade_date TEXT NOT NULL,
  transfer_txn_id TEXT,
  ${STAMPS}
);

CREATE TABLE IF NOT EXISTS balance_entries (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  value INTEGER NOT NULL,             -- cents
  as_of TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  ${STAMPS}
);

CREATE TABLE IF NOT EXISTS price_cache (
  symbol TEXT PRIMARY KEY NOT NULL,
  price REAL NOT NULL,
  currency TEXT NOT NULL,
  price_myr REAL NOT NULL,
  change_pct REAL,
  as_of TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fx_cache (code TEXT PRIMARY KEY NOT NULL, rate_myr REAL NOT NULL, as_of TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS net_worth_snapshots (
  date TEXT PRIMARY KEY NOT NULL,
  assets INTEGER NOT NULL,
  liabilities INTEGER NOT NULL,
  net INTEGER NOT NULL,
  by_class TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

// V2 (fix round 1): gold moves from "GOLD" (also a real NYSE ticker) to the reserved id "metal:XAU".
// Also run after restoring an older backup.
export const GOLD_FIXUP_SQL = `
UPDATE holdings SET symbol = '${GOLD_SYMBOL}' WHERE symbol = '${LEGACY_GOLD_SYMBOL}' AND asset_class = 'gold';
DELETE FROM price_cache WHERE symbol = '${LEGACY_GOLD_SYMBOL}';
`;

// Repair 3-level trees created before the nesting guard: a category that has children goes back to the top level.
const V2 = `${GOLD_FIXUP_SQL}
UPDATE categories SET parent_id = NULL
  WHERE parent_id IS NOT NULL AND id IN (SELECT parent_id FROM categories WHERE parent_id IS NOT NULL AND deleted_at IS NULL);
`;

// V3 (v2 features). New transaction types: 'lend' (money out of an account to people, not spending) and
// 'settle' (money back from people into an account, not income). New source: 'notification'.
// transactions.amount stays the RM value, so every existing total keeps working; trips add the original amount.
const V3 = `
ALTER TABLE transactions ADD COLUMN trip_id TEXT;
ALTER TABLE transactions ADD COLUMN orig_amount INTEGER;   -- minor units of orig_currency
ALTER TABLE transactions ADD COLUMN orig_currency TEXT;    -- NULL = MYR
ALTER TABLE transactions ADD COLUMN fx_rate REAL;          -- RM per 1 unit of orig_currency
ALTER TABLE transactions ADD COLUMN split_id TEXT;

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  aliases TEXT NOT NULL DEFAULT '[]',  -- JSON: bank names learned from payments (e.g. "ALI BIN ABU")
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS splits (
  id TEXT PRIMARY KEY NOT NULL,
  txn_id TEXT,                        -- my-share expense
  paid_by_person_id TEXT,             -- NULL = I paid
  total INTEGER NOT NULL,             -- cents, whole bill
  mode TEXT NOT NULL,                 -- equal|item|amount
  receipt_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS split_shares (
  id TEXT PRIMARY KEY NOT NULL,
  split_id TEXT NOT NULL,
  person_id TEXT,                     -- NULL = me
  amount INTEGER NOT NULL,
  items TEXT NOT NULL DEFAULT '[]',   -- JSON: names of the items this person had (by-item mode)
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS debts (
  id TEXT PRIMARY KEY NOT NULL,
  person_id TEXT NOT NULL,
  split_id TEXT,
  direction TEXT NOT NULL,            -- owed_to_me|i_owe
  amount INTEGER NOT NULL,
  settled_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', -- open|settled
  title TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  ${STAMPS}
);
CREATE INDEX IF NOT EXISTS idx_debts_person ON debts(person_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MYR',
  fx_rate REAL,                       -- RM per 1 unit; NULL = use the live rate
  budget INTEGER,                     -- cents RM
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  target INTEGER NOT NULL,
  target_date TEXT,
  account_id TEXT,                    -- tracks this account's balance; NULL = money set aside by hand
  status TEXT NOT NULL DEFAULT 'active', -- active|done
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS goal_entries (
  id TEXT PRIMARY KEY NOT NULL,
  goal_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  date TEXT NOT NULL,
  note TEXT,
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS notif_apps (
  package TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  account_id TEXT,
  ${STAMPS}
);
CREATE TABLE IF NOT EXISTS notif_log (
  id TEXT PRIMARY KEY NOT NULL,
  package TEXT NOT NULL,
  title TEXT,
  text TEXT,
  posted_at TEXT NOT NULL,
  suggested_id TEXT,
  ${STAMPS}
);
-- Share / scan queue: one row per image, so progress survives the app being closed.
CREATE TABLE IF NOT EXISTS scan_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  batch_id TEXT NOT NULL,
  image_uri TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  source TEXT NOT NULL DEFAULT 'share',
  step TEXT NOT NULL DEFAULT 'waiting', -- waiting|reading|finding|ai|done
  result TEXT,                        -- added|review|check|failed|duplicate|removed
  detail TEXT,                        -- JSON: amount, merchant, count, error, duplicate_of
  suggested_id TEXT,
  txn_id TEXT,
  ${STAMPS}
);
CREATE INDEX IF NOT EXISTS idx_scan_jobs_batch ON scan_jobs(batch_id);
`;

// V4 (fix round 1): repeating records — salary on the 25th, rent, subscriptions.
const V4 = `
ALTER TABLE transactions ADD COLUMN recurring_id TEXT;
CREATE TABLE IF NOT EXISTS recurring (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,                 -- expense|income
  amount INTEGER NOT NULL,            -- cents RM
  account_id TEXT NOT NULL,
  category_id TEXT,
  merchant TEXT NOT NULL DEFAULT '',
  note TEXT,
  day INTEGER NOT NULL,               -- day of the month (29–31 fall back to the month's last day)
  next_date TEXT NOT NULL,            -- next date to add
  end_date TEXT,
  auto INTEGER NOT NULL DEFAULT 1,    -- 1 = add by itself, 0 = put in the Review queue
  paused INTEGER NOT NULL DEFAULT 0,
  ${STAMPS}
);
`;

// V5: account cards — detected bank/e-wallet (provider), custom icon, and 'auto' card colour (brand colour).
// Accounts still on a default colour (column default, first swatch, or the starter accounts' seed colour) switch
// to 'auto' so their cards take the bank's colour; colours the user picked are kept.
// Balance updates use type 'adjust' (signed amount).
const V5 = `
ALTER TABLE accounts ADD COLUMN provider TEXT;
ALTER TABLE accounts ADD COLUMN logo_uri TEXT;
UPDATE accounts SET color = 'auto'
 WHERE color IS NULL OR color = '' OR color IN ('#2F8F6B', '#1F7A5A')
    OR (id = 'acc_bank' AND color = '#3E7CB1') OR (id = 'acc_tng' AND color = '#1565C0');
`;

// V6: the same banking app can supply notifications for multiple PocketDuck accounts.
const V6 = `
SAVEPOINT notif_accounts;
ALTER TABLE notif_apps RENAME TO notif_apps_legacy;
CREATE TABLE notif_apps (
  package TEXT NOT NULL,
  label TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  account_id TEXT NOT NULL,
  ${STAMPS},
  PRIMARY KEY (package, account_id)
);
INSERT INTO notif_apps (package,label,enabled,account_id,created_at,updated_at,deleted_at)
SELECT package,label,enabled,COALESCE(account_id, ''),created_at,updated_at,deleted_at FROM notif_apps_legacy;
DROP TABLE notif_apps_legacy;
PRAGMA user_version = 6;
RELEASE notif_accounts;
`;

// V7: currencies, one per account (like Pip). accounts.currency (always 'MYR' until now) becomes the account's own
// currency; a foreign account's opening_balance is in its minor units. Its records keep `amount` in RM at the day's
// rate (every total stays in RM) and the account's own amount in orig_amount / orig_currency (signed for 'adjust').
// A transfer into an account in another currency stores what arrived in to_amount / to_currency.
// Existing data is all RM, so nothing is rewritten.
const V7 = `
ALTER TABLE transactions ADD COLUMN to_amount INTEGER;      -- minor units of to_currency that arrived (transfers)
ALTER TABLE transactions ADD COLUMN to_currency TEXT;       -- NULL = same as what left
UPDATE accounts SET currency = 'MYR' WHERE currency IS NULL OR TRIM(currency) = '' OR type NOT IN ('cash','bank','ewallet');
UPDATE transactions SET currency = 'MYR' WHERE currency IS NULL OR TRIM(currency) = '';
`;

// V8: AI reads saved by image fingerprint, so scanning the same image again costs nothing and survives leaving the
// screen. A cache, not a record: it stays out of backups and is trimmed to the newest 300.
const V8 = `
CREATE TABLE IF NOT EXISTS ai_cache (
  key TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL,
  reply TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_cache_created ON ai_cache(created_at);
`;

// V9: trips match records by date. trip_id now means a trip picked by hand ('-' = kept off every trip); NULL means
// "whichever trip the date falls in". Old tags are cleared so they follow the dates, but every trip keeps the records
// it counted before (old rule: spending tagged to it and dated inside it):
// 1. Only spending counts toward trips, so other records lose their tag.
// 2. A tag that did not count (dated outside its trip, or its trip deleted) keeps the record off any trip covering
//    that day ('-'); with no trip there it simply follows the dates.
// 3. Untagged imported spending inside a trip stays off it: the old import linked only the rows it tagged.
// 4. A tag that counted follows the dates, unless another trip covers that day too: then it stays as a hand pick.
// Also run when restoring a backup made before V9.
const COVERED = (except: string) =>
  `EXISTS (SELECT 1 FROM trips p WHERE p.deleted_at IS NULL${except} AND substr(transactions.date,1,10) BETWEEN p.start_date AND p.end_date)`;
export const TRIP_TAGS_FIXUP_SQL = `
UPDATE transactions SET trip_id = NULL WHERE type <> 'expense' AND trip_id IS NOT NULL;
UPDATE transactions SET trip_id = CASE WHEN ${COVERED('')} THEN '-' ELSE NULL END
  WHERE trip_id IS NOT NULL AND trip_id <> '-'
    AND NOT EXISTS (SELECT 1 FROM trips p WHERE p.id = transactions.trip_id AND p.deleted_at IS NULL AND substr(transactions.date,1,10) BETWEEN p.start_date AND p.end_date);
UPDATE transactions SET trip_id = '-' WHERE trip_id IS NULL AND type = 'expense' AND source = 'import' AND ${COVERED('')};
UPDATE transactions SET trip_id = NULL WHERE trip_id IS NOT NULL AND trip_id <> '-' AND NOT ${COVERED(' AND p.id <> transactions.trip_id')};
`;
const V9 = TRIP_TAGS_FIXUP_SQL;

export const MIGRATIONS: string[] = [V1, V2, V3, V4, V5, V6, V7, V8, V9];

/**
 * Ledger balance per account: opening + income/settle − expense/transfer-out/lend + transfer-in + adjust (signed).
 * Lives here (not in repo) so the migration tests can run it on node:sqlite. Pass `asOf` twice when dated.
 */
export function balanceSql(dated: boolean): string {
  const dateCond = dated ? 'AND t.date <= ?' : '';
  return `SELECT a.id, a.opening_balance
        + COALESCE((SELECT SUM(CASE WHEN t.type IN ('income','settle') THEN t.amount WHEN t.type IN ('expense','transfer','lend') THEN -t.amount WHEN t.type = 'adjust' THEN t.amount END)
                    FROM transactions t WHERE t.account_id = a.id AND t.deleted_at IS NULL ${dateCond}), 0)
        + COALESCE((SELECT SUM(t.amount) FROM transactions t
                    WHERE t.to_account_id = a.id AND t.type='transfer' AND t.deleted_at IS NULL ${dateCond}), 0) AS bal
     FROM accounts a WHERE a.deleted_at IS NULL`;
}

/**
 * Own-currency movement of accounts not in RM (schema 7+). `nat`: flows already in the account's currency
 * (orig_amount on the paying side, to_amount or orig_amount on the receiving side). `rm`: flows saved only in RM
 * (an older or currency-unaware path), which the caller converts at the cached rate. Opening balance not included.
 * Pass `asOf` twice when dated.
 */
export function nativeBalanceSql(dated: boolean): string {
  const dateCond = dated ? 'AND t.date <= ?' : '';
  return `SELECT a.id,
       COALESCE(SUM(CASE WHEN f.cur = a.currency AND f.nat IS NOT NULL THEN f.sgn * f.nat ELSE 0 END), 0) AS nat,
       COALESCE(SUM(CASE WHEN f.cur = a.currency AND f.nat IS NOT NULL THEN 0 ELSE f.sgn * f.rm END), 0) AS rm
     FROM accounts a JOIN (
       SELECT t.account_id AS acc,
              CASE WHEN t.type IN ('income','settle','adjust') THEN 1 WHEN t.type IN ('expense','transfer','lend') THEN -1 ELSE 0 END AS sgn,
              t.amount AS rm, t.orig_amount AS nat, t.orig_currency AS cur
         FROM transactions t WHERE t.deleted_at IS NULL ${dateCond}
       UNION ALL
       SELECT t.to_account_id, 1, t.amount,
              CASE WHEN t.to_amount IS NOT NULL THEN t.to_amount ELSE t.orig_amount END,
              CASE WHEN t.to_amount IS NOT NULL THEN t.to_currency ELSE t.orig_currency END
         FROM transactions t WHERE t.type = 'transfer' AND t.to_account_id IS NOT NULL AND t.deleted_at IS NULL ${dateCond}
     ) f ON f.acc = a.id
     WHERE a.deleted_at IS NULL AND a.currency <> 'MYR'
     GROUP BY a.id`;
}
export const SCHEMA_VERSION = MIGRATIONS.length;

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let v = row?.user_version ?? 0;
  while (v < MIGRATIONS.length) {
    await db.execAsync(MIGRATIONS[v]);
    v += 1;
    if (v === 1) await seed(db);
    await db.execAsync(`PRAGMA user_version = ${v}`);
  }
}

type Cat = [id: string, name: string, kind: 'expense' | 'income', icon: string, color: string, parent?: string];

export const DEFAULT_CATEGORIES: Cat[] = [
  ['food', 'Food & Drinks', 'expense', 'restaurant', '#E8833A'],
  ['groceries', 'Groceries', 'expense', 'cart', '#7CB342'],
  ['transport', 'Transport', 'expense', 'car', '#3E7CB1'],
  ['petrol', 'Petrol', 'expense', 'speedometer', '#3E7CB1', 'transport'],
  ['toll_parking', 'Toll & Parking', 'expense', 'navigate', '#3E7CB1', 'transport'],
  ['ehailing', 'Grab / e-hailing', 'expense', 'bicycle', '#3E7CB1', 'transport'],
  ['shopping', 'Shopping', 'expense', 'bag-handle', '#C2569B'],
  ['bills', 'Bills & Utilities', 'expense', 'flash', '#F2B632'],
  ['telco', 'Phone & Internet', 'expense', 'wifi', '#F2B632', 'bills'],
  ['housing', 'Rent & Housing', 'expense', 'home', '#8D6E63'],
  ['entertainment', 'Entertainment', 'expense', 'film', '#7E57C2'],
  ['subscriptions', 'Subscriptions', 'expense', 'repeat', '#7E57C2', 'entertainment'],
  ['health', 'Health', 'expense', 'medkit', '#E53935'],
  ['education', 'Education', 'expense', 'school', '#00897B'],
  ['family', 'Family & Kids', 'expense', 'people', '#F06292'],
  ['personal', 'Personal Care', 'expense', 'cut', '#AB47BC'],
  ['insurance', 'Insurance', 'expense', 'shield-checkmark', '#546E7A'],
  ['travel', 'Travel', 'expense', 'airplane', '#26A69A'],
  ['gifts', 'Gifts & Donations', 'expense', 'gift', '#EC407A'],
  ['fees', 'Fees & Charges', 'expense', 'receipt', '#78909C'],
  ['other_exp', 'Others', 'expense', 'ellipsis-horizontal', '#8A94A6'],
  ['salary', 'Salary', 'income', 'briefcase', '#2F8F6B'],
  ['bonus', 'Bonus', 'income', 'trophy', '#2F8F6B'],
  ['side', 'Side Income', 'income', 'construct', '#2F8F6B'],
  ['invest_income', 'Investment Income', 'income', 'trending-up', '#2F8F6B'],
  ['refund', 'Refund / Cashback', 'income', 'return-down-back', '#2F8F6B'],
  ['other_inc', 'Other Income', 'income', 'add-circle', '#2F8F6B'],
];

export async function seedDefaultCategories(db: SQLiteDatabase) {
  const now = new Date().toISOString();
  let i = 0;
  for (const [id, name, kind, icon, color, parent] of DEFAULT_CATEGORIES) {
    await db.runAsync(
      `INSERT OR IGNORE INTO categories (id,name,parent_id,kind,icon,color,sort_order,is_default,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,1,?,?)`,
      [id, name, parent ?? null, kind, icon, color, i++, now, now],
    );
  }
}

async function seed(db: SQLiteDatabase) {
  await seedDefaultCategories(db);
  const now = new Date().toISOString();
  const accounts: [string, string, string, string, string][] = [
    ['acc_cash', 'Cash', 'cash', 'cash', '#2F8F6B'],
    ['acc_bank', 'Bank Account', 'bank', 'business', '#3E7CB1'],
    ['acc_tng', "Touch 'n Go eWallet", 'ewallet', 'phone-portrait', '#1565C0'],
  ];
  let i = 0;
  for (const [id, name, type, icon, color] of accounts) {
    await db.runAsync(
      `INSERT OR IGNORE INTO accounts (id,name,type,icon,color,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`,
      [id, name, type, icon, color, i++, now, now],
    );
  }
}
