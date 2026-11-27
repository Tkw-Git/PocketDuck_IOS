// People, splits and debts. The maths is in lib/split.ts; this file saves it.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import type { Txn } from '../db/repo';
import { allocate, ME, netFor, recordsFor, type SplitMode, type Who } from '../lib/split';
import { today } from '../lib/dates';

const now = () => new Date().toISOString();

export interface Person {
  id: string;
  name: string;
  phone: string | null;
  aliases: string[];
}
type PersonRow = Omit<Person, 'aliases'> & { aliases: string };
const toPerson = (r: PersonRow): Person => {
  let aliases: string[] = [];
  try {
    aliases = JSON.parse(r.aliases || '[]');
  } catch {
    aliases = [];
  }
  return { id: r.id, name: r.name, phone: r.phone, aliases };
};

export interface Debt {
  id: string;
  person_id: string;
  split_id: string | null;
  direction: 'owed_to_me' | 'i_owe';
  amount: number;
  settled_amount: number;
  status: 'open' | 'settled';
  title: string;
  date: string;
  created_at: string;
}

// ---------- people ----------
export async function listPeople(db: SQLiteDatabase): Promise<Person[]> {
  // Most recently used first (newest debt), then by name.
  const rows = await db.getAllAsync<PersonRow>(
    `SELECT p.* FROM people p
     LEFT JOIN (SELECT person_id, MAX(created_at) AS last FROM debts WHERE deleted_at IS NULL GROUP BY person_id) d ON d.person_id = p.id
     WHERE p.deleted_at IS NULL ORDER BY COALESCE(d.last, p.created_at) DESC, p.name COLLATE NOCASE`,
  );
  return rows.map(toPerson);
}

export async function getPerson(db: SQLiteDatabase, id: string): Promise<Person | null> {
  const r = await db.getFirstAsync<PersonRow>('SELECT * FROM people WHERE id = ?', [id]);
  return r ? toPerson(r) : null;
}

export async function savePerson(db: SQLiteDatabase, p: { id?: string; name: string; phone?: string | null }): Promise<string> {
  const name = p.name.trim();
  if (!name) throw new Error('Enter a name.');
  const t = now();
  const id = p.id ?? repo.uid();
  await db.runAsync(
    `INSERT INTO people (id,name,phone,aliases,created_at,updated_at) VALUES (?,?,?,'[]',?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, updated_at=excluded.updated_at`,
    [id, name, p.phone?.trim() || null, t, t],
  );
  return id;
}

// ---------- debts ----------
export function listDebts(db: SQLiteDatabase, personId?: string): Promise<Debt[]> {
  return db.getAllAsync<Debt>(
    `SELECT * FROM debts WHERE deleted_at IS NULL ${personId ? 'AND person_id = ?' : ''} ORDER BY date DESC, created_at DESC`,
    personId ? [personId] : [],
  );
}

export interface PersonSummary {
  person: Person;
  net: number; // + they owe me, − I owe them
  open: number; // open debts
  last: string | null;
}

export async function peopleSummary(db: SQLiteDatabase): Promise<{ people: PersonSummary[]; owedToMe: number; iOwe: number }> {
  const [people, debts] = await Promise.all([listPeople(db), listDebts(db)]);
  const open = debts.filter((d) => d.status === 'open');
  const out = people.map((person) => {
    const mine = debts.filter((d) => d.person_id === person.id);
    const openMine = mine.filter((d) => d.status === 'open');
    return {
      person,
      net: netFor(openMine.map((d) => ({ direction: d.direction, amount: d.amount, settled: d.settled_amount }))),
      open: openMine.length,
      last: mine[0]?.date ?? null,
    };
  });
  out.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || (b.last ?? '').localeCompare(a.last ?? ''));
  const left = (d: Debt) => d.amount - d.settled_amount;
  return {
    people: out,
    owedToMe: open.filter((d) => d.direction === 'owed_to_me').reduce((s, d) => s + left(d), 0),
    iOwe: open.filter((d) => d.direction === 'i_owe').reduce((s, d) => s + left(d), 0),
  };
}

// ---------- save a split ----------
export interface SaveSplit {
  txn: Txn; // the bill, already saved as an expense of the full amount
  title: string;
  mode: SplitMode;
  payer: Who;
  shares: Record<Who, number>;
  /** by item: names of the items each person had (for the share image). */
  itemsByPerson?: Record<Who, string[]>;
  names: Record<Who, string>;
}

/**
 * Turns a saved RM120 expense into: my share as the expense, the rest lent out (I paid), and open debts.
 * When someone else paid, my share stays an expense and a matching 'settle' (borrowed) keeps the account
 * unchanged until I pay them back.
 */
export async function saveSplit(db: SQLiteDatabase, x: SaveSplit): Promise<string> {
  const { txn } = x;
  const rec = recordsFor(txn.amount, x.shares, x.payer);
  const splitId = repo.uid();
  const t = now();
  const title = x.title.trim() || txn.merchant || 'Shared bill';
  const others = Object.keys(x.shares).filter((w) => w !== ME && x.shares[w] > 0);
  const forNames = others.map((w) => x.names[w]).join(', ');

  await db.withTransactionAsync(async () => {
    if (rec.myExpense > 0) {
      await db.runAsync('UPDATE transactions SET amount = ?, split_id = ?, updated_at = ? WHERE id = ?', [rec.myExpense, splitId, t, txn.id]);
    } else {
      await db.runAsync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, txn.id]);
    }
    const extra = async (type: 'lend' | 'settle', amount: number, merchant: string) => {
      if (amount <= 0) return;
      const id = await repo.saveTransaction(db, {
        type, amount, account_id: txn.account_id, to_account_id: null, category_id: null, date: txn.date, time: txn.time,
        merchant, note: null, source: 'split', receipt_id: null,
      });
      await db.runAsync('UPDATE transactions SET split_id = ? WHERE id = ?', [splitId, id]);
    };
    await extra('lend', rec.lend, `${title} · for ${forNames}`);
    await extra('settle', rec.borrow, `${x.names[x.payer] ?? 'Someone'} paid · ${title}`);

    await db.runAsync(
      'INSERT INTO splits (id,txn_id,paid_by_person_id,total,mode,receipt_id,title,date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [splitId, rec.myExpense > 0 ? txn.id : null, x.payer === ME ? null : x.payer, txn.amount, x.mode, txn.receipt_id, title, txn.date, t, t],
    );
    for (const [who, amount] of Object.entries(x.shares)) {
      await db.runAsync('INSERT INTO split_shares (id,split_id,person_id,amount,items,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', [
        repo.uid(), splitId, who === ME ? null : who, amount, JSON.stringify(x.itemsByPerson?.[who] ?? []), t, t,
      ]);
    }
    for (const d of rec.debts) {
      await db.runAsync(
        'INSERT INTO debts (id,person_id,split_id,direction,amount,settled_amount,status,title,date,created_at,updated_at) VALUES (?,?,?,?,?,0,\'open\',?,?,?,?)',
        [repo.uid(), d.person, splitId, d.direction, d.amount, title, txn.date, t, t],
      );
    }
  });
  return splitId;
}

export async function splitOf(db: SQLiteDatabase, txnId: string) {
  return db.getFirstAsync<{ id: string }>('SELECT split_id AS id FROM transactions WHERE id = ? AND split_id IS NOT NULL', [txnId]);
}

// ---------- settle up ----------
/**
 * Money between me and one person. When they owe me, it comes into `accountId` ('settle');
 * when I owe them, it goes out of `accountId` ('lend'). Oldest debts close first.
 */
export async function settleUp(db: SQLiteDatabase, personId: string, amount: number, accountId: string, date = today()) {
  const person = await getPerson(db, personId);
  if (!person) throw new Error('Person not found.');
  const debts = (await listDebts(db, personId)).filter((d) => d.status === 'open');
  const net = netFor(debts.map((d) => ({ direction: d.direction, amount: d.amount, settled: d.settled_amount })));
  if (net === 0) throw new Error('Nothing open with this person.');
  const theyPay = net > 0;
  const side = debts.filter((d) => d.direction === (theyPay ? 'owed_to_me' : 'i_owe'));
  const pay = Math.min(Math.round(amount), Math.abs(net));
  if (pay <= 0) throw new Error('Enter an amount above RM 0.');
  const { parts } = allocate(side.map((d) => ({ id: d.id, amount: d.amount, settled: d.settled_amount, date: d.date, created_at: d.created_at })), pay);
  const t = now();
  await db.withTransactionAsync(async () => {
    await repo.saveTransaction(db, {
      type: theyPay ? 'settle' : 'lend', amount: pay, account_id: accountId, to_account_id: null, category_id: null, date, time: null,
      merchant: theyPay ? `${person.name} paid you back` : `You paid ${person.name} back`, note: null, source: 'split', receipt_id: null,
    });
    for (const p of parts) {
      await db.runAsync(
        `UPDATE debts SET settled_amount = settled_amount + ?, status = CASE WHEN ? THEN 'settled' ELSE status END, updated_at = ? WHERE id = ?`,
        [p.amount, p.closes ? 1 : 0, t, p.id],
      );
    }
  });
  return { paid: pay, theyPay };
}

// ---------- share image data ----------
export interface ShareLine {
  name: string;
  amount: number;
  sub?: string;
}

export async function splitShareLines(db: SQLiteDatabase, splitId: string) {
  const split = await db.getFirstAsync<{ id: string; title: string; date: string; total: number; paid_by_person_id: string | null; receipt_id: string | null }>(
    'SELECT * FROM splits WHERE id = ?',
    [splitId],
  );
  if (!split) return null;
  const [shares, people] = await Promise.all([
    db.getAllAsync<{ person_id: string | null; amount: number; items: string }>('SELECT person_id, amount, items FROM split_shares WHERE split_id = ? AND deleted_at IS NULL', [splitId]),
    listPeople(db),
  ]);
  const nameOf = (id: string | null) => (id ? people.find((p) => p.id === id)?.name ?? 'Someone' : 'Me');
  const lines: ShareLine[] = shares
    .sort((a, b) => (a.person_id === null ? -1 : b.person_id === null ? 1 : 0))
    .map((s) => {
      let names: string[] = [];
      try {
        names = JSON.parse(s.items || '[]');
      } catch {
        names = [];
      }
      return { name: nameOf(s.person_id), amount: s.amount, sub: names.length ? names.join(', ') : undefined };
    });
  return { title: split.title, date: split.date, total: split.total, paidBy: nameOf(split.paid_by_person_id), lines };
}
