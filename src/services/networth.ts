// Net worth engine: values every account and holding in MYR, refreshes live prices, writes daily snapshots.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import type { Account, Holding, PriceRow } from '../db/repo';
import { accrueSimple, marketValue, positionFromTrades, showAsLiability, type AssetClass, type Position } from '../lib/networth';
import { marketFx, marketQuotes } from './market';
import { today, toISODate } from '../lib/dates';
import { isForeign, minorToRm, normCode } from '../lib/currency';

export interface HoldingValue {
  holding: Holding;
  position: Position;
  price: PriceRow | null;
  value: number; // MYR cents (falls back to cost basis when no price yet)
  priced: boolean;
  dayChange: number; // cents
  unrealised: number; // cents
  unrealisedPct: number | null;
}

export interface AccountValue {
  account: Account;
  value: number; // cents, signed (liabilities negative); a foreign account at today's rate (0 without a rate)
  /** The account's own currency ('MYR' for most). */
  currency: string;
  /** Balance in the account's own minor units (CNY fen, JPY yen); same as value for RM accounts. */
  native: number;
  /** RM per 1 unit used for value (1 for RM; null = no rate yet, so value is 0). */
  rate: number | null;
  cls: AssetClass;
  holdings: HoldingValue[];
  cash: number; // uninvested cash for investment accounts
}

export interface NetWorth {
  assets: number;
  liabilities: number; // positive number
  net: number;
  dayChange: number;
  /** Market value now of the priced holdings that count towards net worth (base for the day-change %). */
  pricedValue: number;
  byClass: Record<AssetClass, number>;
  accounts: AccountValue[];
  holdings: HoldingValue[];
  pricesAsOf: string | null;
  unpriced: number; // holdings without a live price
  /** Account currencies with no exchange rate yet (their accounts count as RM 0 until one is fetched or typed). */
  noRate: string[];
}

const emptyClasses = (): Record<AssetClass, number> => ({
  cash: 0, ewallet: 0, stock: 0, crypto: 0, gold: 0, retirement: 0, property: 0, other: 0, receivable: 0, liability: 0,
});

export async function computeNetWorth(db: SQLiteDatabase, asOf: string = today()): Promise<NetWorth> {
  const [accounts, balances, holdings, trades, prices, entries, fx] = await Promise.all([
    repo.listAccounts(db),
    repo.accountBalances(db),
    repo.listHoldings(db),
    repo.listTrades(db),
    repo.cachedPrices(db),
    repo.latestBalanceEntries(db),
    repo.cachedFx(db),
  ]);
  const noRate = new Set<string>();

  const holdingValues: HoldingValue[] = holdings.map((h) => {
    const position = positionFromTrades(
      trades
        .filter((t) => t.holding_id === h.id)
        .map(repo.toTradeInput),
    );
    const price = prices.get(h.symbol) ?? null;
    const mv = price ? marketValue(position.qty, price.price_myr) : null;
    const value = mv ?? position.costBasis;
    const change = price?.change_pct ?? null;
    const dayChange = mv !== null && change !== null ? Math.round(mv - mv / (1 + change)) : 0;
    const unrealised = mv !== null ? mv - position.costBasis : 0;
    return {
      holding: h,
      position,
      price,
      value,
      priced: mv !== null,
      dayChange,
      unrealised,
      unrealisedPct: mv !== null && position.costBasis > 0 ? unrealised / position.costBasis : null,
    };
  });

  const byClass = emptyClasses();
  let assets = 0;
  let liabilities = 0;
  const accountValues: AccountValue[] = [];

  for (const a of accounts) {
    const ledger = balances.get(a.id) ?? a.opening_balance;
    // Cash, bank and e-wallet can be held in another currency: its own balance, valued in RM at today's rate.
    const code = normCode(a.currency);
    const foreign = isForeign(code) && !['investment', 'asset'].includes(a.type);
    const rate = foreign ? fx.get(code)?.rate_myr ?? null : 1;
    if (foreign && !rate) noRate.add(code);
    let value = foreign ? (rate ? minorToRm(ledger, code, rate) : 0) : ledger;
    let cls: AssetClass = 'cash';
    let cash = 0;
    let hv: HoldingValue[] = [];

    switch (a.type) {
      case 'ewallet':
        cls = 'ewallet';
        break;
      case 'credit':
      case 'loan':
        cls = 'liability';
        break;
      case 'investment': {
        hv = holdingValues.filter((x) => x.holding.account_id === a.id);
        cash = ledger + hv.reduce((s, x) => s + x.position.cashEffect, 0);
        value = cash + hv.reduce((s, x) => s + x.value, 0);
        break;
      }
      case 'asset': {
        const e = entries.get(a.id);
        const base = e ?? { value: a.opening_balance, as_of: asOf };
        value = accrueSimple(base.value, a.interest_rate, base.as_of, asOf, a.maturity_date);
        cls = (a.asset_class as AssetClass) || 'other';
        break;
      }
    }

    accountValues.push({ account: a, value, cls, holdings: hv, cash, currency: foreign ? code : 'MYR', native: foreign ? ledger : value, rate });
    if (!a.include_in_networth) continue;

    if (a.type === 'investment') {
      for (const x of hv) {
        byClass[x.holding.asset_class] += x.value;
        assets += x.value;
      }
      if (cash >= 0) {
        byClass.cash += cash;
        assets += cash;
      } else {
        byClass.liability += -cash;
        liabilities += -cash;
      }
    } else if (showAsLiability(a.type)) {
      if (value < 0) {
        byClass.liability += -value;
        liabilities += -value;
      } else {
        // An overpaid credit card is a small asset, counted as cash.
        byClass.cash += value;
        assets += value;
      }
    } else {
      // Cash, bank, e-wallet and other assets stay assets even when below zero (B3): an overdrawn
      // wallet lowers total assets instead of turning into a debt.
      byClass[cls] += value;
      assets += value;
    }
  }

  // Split debts: money friends owe you is an asset ("Owed to you"); money you owe them is a liability.
  const debts = await repo.openDebtTotals(db);
  byClass.receivable += debts.owedToMe;
  assets += debts.owedToMe;
  byClass.liability += debts.iOwe;
  liabilities += debts.iOwe;

  const counted = holdingValues.filter((x) => accounts.find((a) => a.id === x.holding.account_id)?.include_in_networth);
  const asOfs = counted.map((x) => x.price?.as_of).filter(Boolean) as string[];
  return {
    assets,
    liabilities,
    net: assets - liabilities,
    dayChange: counted.reduce((s, x) => s + x.dayChange, 0),
    pricedValue: counted.reduce((s, x) => s + (x.priced ? x.value : 0), 0),
    byClass,
    accounts: accountValues,
    holdings: holdingValues,
    pricesAsOf: asOfs.length ? asOfs.sort()[0] : null,
    unpriced: counted.filter((x) => !x.priced && x.position.qty > 0).length,
    noRate: [...noRate],
  };
}

const REFRESH_MS = 15 * 60 * 1000;

/**
 * Today's rate for every currency an account is held in (cached per day, so this is cheap when already fresh).
 * Returns the codes that could not be fetched and have no cached rate.
 */
export async function refreshAccountFx(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ currency: string }>("SELECT DISTINCT currency FROM accounts WHERE deleted_at IS NULL AND currency <> 'MYR'");
  const missing: string[] = [];
  for (const { currency } of rows) {
    try {
      await fxRateFor(db, currency);
    } catch {
      missing.push(normCode(currency));
    }
  }
  return missing;
}

/** Refresh live prices for all holdings. Returns error strings (empty when all succeeded). */
export async function refreshPrices(db: SQLiteDatabase, force = false): Promise<{ updated: number; errors: string[]; skipped: boolean }> {
  const fxMissing = await refreshAccountFx(db);
  const fxErrors = fxMissing.map((c) => `No exchange rate for ${c} (offline?). Open the account to type one.`);
  const last = await repo.getSetting(db, 'prices_refreshed_at');
  if (!force && last && Date.now() - Date.parse(last) < REFRESH_MS) return { updated: 0, errors: fxErrors, skipped: true };
  const holdings = await repo.listHoldings(db);
  const symbols = [...new Set(holdings.map((h) => h.symbol))];
  if (!symbols.length) return { updated: 0, errors: fxErrors, skipped: false };

  const result = await marketQuotes(db, symbols);

  for (const q of result.quotes) await repo.upsertPrice(db, q);
  for (const [code, rate] of Object.entries(result.fx ?? {})) if (code !== 'MYR') await repo.upsertFx(db, code, rate);
  await repo.setSetting(db, 'prices_refreshed_at', new Date().toISOString());
  return { updated: result.quotes.length, errors: [...fxErrors, ...(result.errors ?? [])], skipped: false };
}

/** FX rate for a trade currency: cached if fresh today, otherwise fetched. */
export async function fxRateFor(db: SQLiteDatabase, code: string): Promise<number> {
  if (code.toUpperCase() === 'MYR') return 1;
  const cached = (await repo.cachedFx(db)).get(code.toUpperCase());
  // as_of is a UTC timestamp; compare it as a local (Malaysian) day.
  if (cached && toISODate(new Date(cached.as_of)) === today()) return cached.rate_myr;
  try {
    const r = await marketFx(db, code);
    await repo.upsertFx(db, code.toUpperCase(), r);
    return r;
  } catch {
    if (cached) return cached.rate_myr;
    throw new Error(`No exchange rate for ${code}`);
  }
}

/** Write (or overwrite) today's snapshot. */
export async function takeSnapshot(db: SQLiteDatabase, nw?: NetWorth) {
  const v = nw ?? (await computeNetWorth(db));
  await repo.upsertSnapshot(db, { date: today(), assets: v.assets, liabilities: v.liabilities, net: v.net, byClass: v.byClass });
}

/**
 * "Update" on an account card: make the account worth `value` (signed cents) as of today.
 * Assets get a value entry; ledger accounts (cash, bank, e-wallet, card, loan, broker cash) get a signed 'adjust' row
 * for the difference, so history stays right and nothing counts as spending or income.
 * Investment accounts: `value` is the uninvested cash, or with `total: true` the whole account (cash + holdings,
 * e.g. a broker screenshot), in which case the holdings' value is taken off first.
 */
export async function setAccountValue(db: SQLiteDatabase, accountId: string, value: number, opts: { total?: boolean } = {}): Promise<{ delta: number }> {
  const acc = await repo.getAccount(db, accountId);
  if (!acc) throw new Error('Account not found');
  const d = today();
  let delta: number;
  if (acc.type === 'investment') {
    const av = (await computeNetWorth(db)).accounts.find((x) => x.account.id === accountId);
    const cash = av?.cash ?? 0;
    const holdings = (av?.value ?? 0) - cash;
    delta = (opts.total ? value - holdings : value) - cash;
    await repo.addAdjustment(db, accountId, delta, d);
  } else if (acc.type === 'asset') {
    const before = (await computeNetWorth(db)).accounts.find((x) => x.account.id === accountId)?.value ?? 0;
    delta = value - before;
    await repo.addBalanceEntry(db, accountId, value, d);
  } else {
    const nowBal = (await repo.accountBalances(db)).get(accountId) ?? acc.opening_balance;
    delta = value - nowBal;
    await repo.addAdjustment(db, accountId, delta, d);
  }
  await takeSnapshot(db);
  return { delta };
}
