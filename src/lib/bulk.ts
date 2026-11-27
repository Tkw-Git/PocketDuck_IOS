// Pure rules for bulk edits (History → long-press → select → action).

export type BulkTxn = {
  id: string;
  type: 'expense' | 'income' | 'transfer' | 'lend' | 'settle' | 'adjust';
  to_account_id: string | null;
  merchant_key: string;
  source?: string;
  split_id?: string | null;
};

/** Same rule as the transaction screen: balance adjustments, trade rows and split rows can't be edited here. */
export const isLocked = (t: BulkTxn) => t.type === 'adjust' || t.type === 'lend' || t.type === 'settle' || t.source === 'investment' || !!t.split_id;

export type BulkAction =
  | { kind: 'category'; categoryId: string; categoryKind: 'expense' | 'income' }
  | { kind: 'account'; accountId: string }
  | { kind: 'date'; date: string };

export type BulkPlan = {
  /** Transactions the action applies to. */
  ids: string[];
  /** Selected but left alone (e.g. a transfer has no category). */
  skipped: number;
  /** Merchant memory to teach: merchant → category. */
  learn: { key: string; categoryId: string }[];
};

/**
 * Decide which selected transactions an action can change.
 * - Category: only transactions of the same kind (an expense category on expenses). Transfers are skipped.
 * - Account: everything, except a transfer whose "to" account is that account (it would move money to itself).
 * - Date: everything.
 * Locked rows (balance adjustments, trades, split bills) are always skipped.
 */
export function planBulk(txns: BulkTxn[], action: BulkAction): BulkPlan {
  const open = txns.filter((t) => !isLocked(t));
  if (action.kind === 'category') {
    const fit = open.filter((t) => t.type === action.categoryKind);
    const keys = [...new Set(fit.map((t) => t.merchant_key).filter(Boolean))];
    return { ids: fit.map((t) => t.id), skipped: txns.length - fit.length, learn: keys.map((key) => ({ key, categoryId: action.categoryId })) };
  }
  if (action.kind === 'account') {
    const fit = open.filter((t) => !(t.type === 'transfer' && t.to_account_id === action.accountId));
    return { ids: fit.map((t) => t.id), skipped: txns.length - fit.length, learn: [] };
  }
  return { ids: open.map((t) => t.id), skipped: txns.length - open.length, learn: [] };
}

/** "3 moved to Food & Drinks · 1 skipped" */
export function bulkMessage(done: number, skipped: number, what: string): string {
  const main = done ? `${done} ${what}` : 'Nothing changed';
  return skipped ? `${main} · ${skipped} skipped` : main;
}
