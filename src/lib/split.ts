// Split-bill maths (pure, unit-tested). All money in integer sen.
//
// Accounting (Tkw, 24 Nov 2026): only MY share is spending. When I pay, the rest goes out of my account as
// 'lend' and friends owe it to me. When a friend pays, my share is spending funded by a debt I owe them
// (an expense plus a matching 'settle' into the same account, so the account doesn't move until I pay back).

export const ME = 'me';
export type Who = string; // ME or a person id

export type SplitMode = 'equal' | 'item' | 'amount';

export interface SplitItem {
  id: string;
  name: string;
  amount: number; // sen, the line total as printed
}

export interface SplitInput {
  total: number; // sen, what was actually paid
  mode: SplitMode;
  people: Who[]; // everyone in the split, ME included when I had something
  payer: Who;
  items?: SplitItem[];
  /** by item: item id -> who shares it (2+ people share it equally) */
  assign?: Record<string, Who[]>;
  /** by amount: what each person had */
  amounts?: Record<Who, number>;
}

export interface SplitResult {
  shares: Record<Who, number>;
  /** Not yet given to anyone (by item / by amount). Must be 0 to save. Negative = more than the bill. */
  unassigned: number;
  error: string | null;
}

/** Spread `total` over weights, rounding to the sen; leftover sen go to `payer` (or the first person). */
export function spread(total: number, weights: Record<Who, number>, payer: Who): Record<Who, number> {
  const who = Object.keys(weights).filter((w) => weights[w] > 0);
  const sum = who.reduce((s, w) => s + weights[w], 0);
  const out: Record<Who, number> = {};
  if (!who.length || sum <= 0) return out;
  let given = 0;
  for (const w of who) {
    out[w] = Math.floor((total * weights[w]) / sum);
    given += out[w];
  }
  const rest = total - given;
  const to = who.includes(payer) ? payer : who[0];
  out[to] += rest;
  return out;
}

export function computeSplit(x: SplitInput): SplitResult {
  const people = [...new Set(x.people)];
  if (x.total <= 0) return { shares: {}, unassigned: 0, error: 'The bill amount must be above RM 0.' };
  if (people.length < 2) return { shares: {}, unassigned: x.total, error: 'Add at least one more person.' };

  if (x.mode === 'equal') {
    return { shares: spread(x.total, Object.fromEntries(people.map((p) => [p, 1])), x.payer), unassigned: 0, error: null };
  }

  if (x.mode === 'amount') {
    const shares: Record<Who, number> = {};
    let given = 0;
    for (const p of people) {
      const a = Math.max(0, Math.round(x.amounts?.[p] ?? 0));
      if (a) shares[p] = a;
      given += a;
    }
    const unassigned = x.total - given;
    return { shares, unassigned, error: unassigned === 0 ? null : unassigned > 0 ? 'Give every sen of the bill to someone.' : 'The amounts add up to more than the bill.' };
  }

  // By item: each person's item subtotal decides their part of the whole bill, so service charge, SST,
  // discounts and rounding are shared in the same proportion.
  const items = (x.items ?? []).filter((i) => i.amount > 0);
  const itemsSum = items.reduce((s, i) => s + i.amount, 0);
  if (!items.length || itemsSum <= 0) return { shares: {}, unassigned: x.total, error: 'Add the items first.' };
  const sub: Record<Who, number> = {};
  let unassignedSub = 0;
  for (const it of items) {
    const who = (x.assign?.[it.id] ?? []).filter((w) => people.includes(w));
    if (!who.length) {
      unassignedSub += it.amount;
      continue;
    }
    for (const w of who) sub[w] = (sub[w] ?? 0) + it.amount / who.length;
  }
  if (unassignedSub > 0) {
    // Show what's left in bill terms (with its share of SST etc.) so the number matches the total.
    const unassigned = Math.round((x.total * unassignedSub) / itemsSum);
    return { shares: spread(x.total - unassigned, sub, x.payer), unassigned, error: 'Give every item to someone.' };
  }
  return { shares: spread(x.total, sub, x.payer), unassigned: 0, error: null };
}

export interface SplitRecords {
  /** My share: an expense (0 = I had nothing, no expense). */
  myExpense: number;
  /** Money out of my account for the others' shares (I paid). */
  lend: number;
  /** Money "in" that funds my share when someone else paid (it becomes a debt I owe). */
  borrow: number;
  debts: { person: Who; direction: 'owed_to_me' | 'i_owe'; amount: number }[];
}

/** What to save for a finished split. */
export function recordsFor(total: number, shares: Record<Who, number>, payer: Who): SplitRecords {
  const mine = shares[ME] ?? 0;
  if (payer === ME) {
    const debts = Object.entries(shares)
      .filter(([p, a]) => p !== ME && a > 0)
      .map(([person, amount]) => ({ person, direction: 'owed_to_me' as const, amount }));
    return { myExpense: mine, lend: total - mine, borrow: 0, debts };
  }
  // Someone else paid: only my part concerns me (what the others owe the payer is between them).
  return { myExpense: mine, lend: 0, borrow: mine, debts: mine > 0 ? [{ person: payer, direction: 'i_owe', amount: mine }] : [] };
}

export interface OpenDebt {
  id: string;
  amount: number;
  settled: number;
  date: string;
  created_at: string;
}

/** Settle up: pay off the oldest debts first. Returns how much goes to each debt and whatever is left over. */
export function allocate(debts: OpenDebt[], pay: number): { parts: { id: string; amount: number; closes: boolean }[]; left: number } {
  const sorted = [...debts].sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
  const parts: { id: string; amount: number; closes: boolean }[] = [];
  let left = Math.max(0, Math.round(pay));
  for (const d of sorted) {
    if (left <= 0) break;
    const open = d.amount - d.settled;
    if (open <= 0) continue;
    const take = Math.min(open, left);
    parts.push({ id: d.id, amount: take, closes: take === open });
    left -= take;
  }
  return { parts, left };
}

/** One person's position: positive = they owe me, negative = I owe them. */
export function netFor(debts: { direction: 'owed_to_me' | 'i_owe'; amount: number; settled: number }[]): number {
  return debts.reduce((s, d) => s + (d.direction === 'owed_to_me' ? 1 : -1) * (d.amount - d.settled), 0);
}
