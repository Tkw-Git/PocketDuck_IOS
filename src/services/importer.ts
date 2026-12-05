// Import: pick a CSV / Excel file, read it into rows, and write a planned import to the database.
import { expectExternal } from './appLock';
import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { readSheet } from 'read-excel-file/universal';
import * as repo from '../db/repo';
import { parseCsv, type Cell, type ImportPlan, type Ref } from '../lib/importer';
import { merchantKey } from '../lib/merchant';
import { NO_TRIP } from './trips';
import type { AiBalance, AiTrip } from '../lib/aiImport';

export interface PickedSheet {
  name: string;
  rows: Cell[][]; // including the header row
}

const isExcel = (name: string, mime?: string | null) =>
  /\.xlsx$/i.test(name) || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Opens the file picker. null when cancelled. */
export async function pickSheet(): Promise<PickedSheet | null> {
  expectExternal();
  const res = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  });
  if (res.canceled) return null;
  const a = res.assets[0];
  const name = a.name ?? 'file';
  if (/\.xls$/i.test(name)) throw new Error('Old .xls files are not supported. In Excel, use File → Save As → Excel Workbook (.xlsx) or CSV.');
  const web = Platform.OS === 'web';
  if (isExcel(name, a.mimeType)) {
    const bytes = web ? await (await fetch(a.uri)).arrayBuffer() : await new File(a.uri).arrayBuffer();
    let data: Cell[][];
    try {
      data = (await readSheet(bytes)) as Cell[][];
    } catch {
      throw new Error("That Excel file couldn't be read. Try saving it again as .xlsx or CSV.");
    }
    return { name, rows: data.filter((r) => r.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) };
  }
  const text = web ? await (await fetch(a.uri)).text() : await new File(a.uri).text();
  if (/\u0000/.test(text.slice(0, 2000))) throw new Error("That doesn't look like a CSV or Excel file.");
  return { name, rows: parseCsv(text) };
}

/** Opens the file picker for a saved AI reply (.json or .txt). null when cancelled. */
export async function pickJsonText(): Promise<{ name: string; text: string } | null> {
  expectExternal();
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
  if (res.canceled) return null;
  const a = res.assets[0];
  const text = Platform.OS === 'web' ? await (await fetch(a.uri)).text() : await new File(a.uri).text();
  return { name: a.name ?? 'file.json', text };
}

export interface ImportExtras {
  /** Trips named by the advanced import. Matched to existing trips by name, otherwise created. */
  trips?: AiTrip[];
  /** Latest balances. New accounts always start from them; existing accounts only when `updateBalances`. */
  balances?: AiBalance[];
  updateBalances?: boolean;
}

/** Writes the plan in one database transaction. Returns the number of transactions added. */
export async function commitImport(db: SQLiteDatabase, plan: ImportPlan, extras: ImportExtras = {}): Promise<number> {
  const ids = new Map<string, string>();
  const resolve = (r: Ref | null): string | null => (r === null ? null : 'id' in r ? r.id : ids.get(r.key) ?? null);
  const t = new Date().toISOString();
  const learned = new Map<string, string>();
  const lc = (x: string) => x.trim().toLowerCase();
  const balances = extras.balances ?? [];
  const typeByName = new Map(balances.map((b) => [lc(b.name), b.type]));

  await db.withTransactionAsync(async () => {
    const created = new Set<string>();
    for (const a of plan.newAccounts) {
      const type = typeByName.get(lc(a.name)) ?? 'bank';
      const id = await repo.saveAccount(db, { name: a.name, type, asset_class: type === 'asset' ? 'other' : null });
      ids.set(a.key, id);
      created.add(id);
    }
    // Accounts that only appear in the balances list.
    const accId = new Map((await repo.listAccounts(db, true)).map((a) => [lc(a.name), a.id]));
    for (const b of balances) {
      if (accId.has(lc(b.name))) continue;
      const id = await repo.saveAccount(db, { name: b.name, type: b.type, asset_class: b.type === 'asset' ? 'other' : null });
      accId.set(lc(b.name), id);
      created.add(id);
    }
    // Trips: reuse by name, else create. Every record in a trip's dates counts toward it by date; a row's tag only
    // matters where trips overlap (it pins the row to the named trip).
    // A tag is kept only for rows dated inside that trip: a kept trip_id counts as picked by hand (any date), so a
    // tag outside the dates would pull the row into the trip. Untagged rows follow the dates as usual.
    const tripId = new Map<string, string>();
    const tripDates = new Map<string, { start: string; end: string }>();
    if (plan.txns.some((x) => x.trip)) {
      for (const h of await db.getAllAsync<{ id: string; name: string; start_date: string; end_date: string }>(
        'SELECT id, name, start_date, end_date FROM trips WHERE deleted_at IS NULL',
      )) {
        tripId.set(lc(h.name), h.id);
        tripDates.set(h.id, { start: h.start_date, end: h.end_date });
      }
      for (const tr of extras.trips ?? []) {
        if (tripId.has(lc(tr.name)) || !plan.txns.some((x) => x.trip && lc(x.trip) === lc(tr.name))) continue;
        const id = repo.uid();
        await db.runAsync(
          `INSERT INTO trips (id,name,start_date,end_date,currency,fx_rate,budget,created_at,updated_at) VALUES (?,?,?,?,'MYR',NULL,NULL,?,?)`,
          [id, tr.name, tr.start, tr.end, t, t],
        );
        tripId.set(lc(tr.name), id);
        tripDates.set(id, { start: tr.start, end: tr.end });
      }
    }
    // A tagged row dated outside its trip is kept off whichever other trip covers that day (NO_TRIP), so it never
    // lands in a trip the file didn't name.
    const taggedTrip = (x: (typeof plan.txns)[number]) => {
      const id = x.trip ? tripId.get(lc(x.trip)) : undefined;
      if (!id) return null;
      const d = tripDates.get(id);
      const day = x.date.slice(0, 10);
      if (d && d.start <= day && day <= d.end) return id;
      const covered = [...tripDates.values()].some((o) => o.start <= day && day <= o.end);
      return covered && x.type === 'expense' ? NO_TRIP : null;
    };
    // Parents before children.
    const cats = [...plan.newCategories].sort((x, y) => Number(!!x.parent && 'key' in x.parent) - Number(!!y.parent && 'key' in y.parent));
    for (const c of cats) {
      const id = repo.uid();
      await db.runAsync(
        `INSERT INTO categories (id,name,parent_id,kind,icon,color,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [id, c.name, resolve(c.parent), c.kind, 'pricetag', '#8A94A6', 999, t, t],
      );
      ids.set(c.key, id);
    }
    for (const x of plan.txns) {
      const categoryId = resolve(x.category);
      const key = merchantKey(x.merchant);
      await db.runAsync(
        `INSERT INTO transactions (id,type,amount,currency,account_id,to_account_id,category_id,date,time,merchant,merchant_key,note,source,trip_id,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'import',?,?,?)`,
        [
          repo.uid(), x.type, x.amount, 'MYR', resolve(x.account), resolve(x.toAccount), categoryId, x.date, x.time, x.merchant, key, x.note,
          taggedTrip(x), t, t,
        ],
      );
      if (categoryId && key) learned.set(key, categoryId); // latest row wins
    }
    // Balances: each account shows the stated balance on its as-of date.
    for (const b of balances) {
      const id = accId.get(lc(b.name));
      if (!id) continue;
      const isNew = created.has(id);
      if (!isNew && !extras.updateBalances) continue;
      if (b.type === 'asset') {
        await repo.addBalanceEntry(db, id, b.balance, b.asOf);
        continue;
      }
      const ledger = (await repo.accountBalances(db, b.asOf)).get(id) ?? 0;
      const delta = b.balance - ledger;
      if (!delta) continue;
      // A new account gets the right opening balance; an existing one gets a dated balance adjustment.
      if (isNew) await db.runAsync('UPDATE accounts SET opening_balance = opening_balance + ?, updated_at = ? WHERE id = ?', [delta, t, id]);
      else await repo.addAdjustment(db, id, delta, b.asOf);
    }
  });
  // Merchant memory, so scans and manual entry pick the same categories as the old app did.
  for (const [k, c] of learned) await repo.learnMerchant(db, k, c);
  return plan.txns.length;
}
