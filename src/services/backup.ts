// Backup / restore as a JSON file, and CSV export. Files are handed to the system share sheet,
// so the user can save them to Google Drive, email, or Files.
import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { BACKUP_TABLES, listAccounts, listCategories, listTransactions } from '../db/repo';
import { GOLD_FIXUP_SQL, SCHEMA_VERSION, TRIP_TAGS_FIXUP_SQL } from '../db/schema';
import { toCsv } from '../lib/csv';
import { expectExternal } from './appLock';
import { today } from '../lib/dates';

const FORMAT = 'moneyrecord-backup';

async function writeAndShare(name: string, content: string, mimeType: string) {
  if (Platform.OS === 'web') {
    // Browser preview: expo-file-system and the share sheet don't exist, so download the file instead.
    const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(content);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  expectExternal();
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}

export async function exportBackup(db: SQLiteDatabase) {
  const tables: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) tables[t] = await db.getAllAsync(`SELECT * FROM ${t}`);
  const payload = { format: FORMAT, schema: SCHEMA_VERSION, exported_at: new Date().toISOString(), tables };
  await writeAndShare(`moneyrecord-backup-${today()}.json`, JSON.stringify(payload), 'application/json');
}

/** Replaces all local data with the backup's. Returns the number of rows restored. */
export async function pickAndRestore(db: SQLiteDatabase): Promise<number | null> {
  expectExternal();
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', '*/*'], copyToCacheDirectory: true });
  if (res.canceled) return null;
  const uri = res.assets[0].uri;
  const text = Platform.OS === 'web' ? await (await fetch(uri)).text() : await new File(uri).text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not a PocketDuck backup.');
  }
  if (data?.format !== FORMAT || typeof data.tables !== 'object') throw new Error('That file is not a PocketDuck backup.');
  if (data.schema > SCHEMA_VERSION) throw new Error('This backup is from a newer app version. Update the app first.');

  let n = 0;
  await db.withTransactionAsync(async () => {
    for (const t of BACKUP_TABLES) {
      const rows: Record<string, unknown>[] = Array.isArray(data.tables[t]) ? data.tables[t] : [];
      await db.runAsync(`DELETE FROM ${t}`);
      const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${t})`);
      const allowed = new Set(cols.map((c) => c.name));
      for (const r of rows) {
        if (t === 'notif_apps' && r.account_id == null) r.account_id = '';
        const keys = Object.keys(r).filter((k) => allowed.has(k));
        if (!keys.length) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO ${t} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
          keys.map((k) => r[k] as string | number | null),
        );
        n++;
      }
    }
    // Backups made before schema 2 still use the old gold id.
    if ((Number(data.schema) || 1) < 2) await db.execAsync(GOLD_FIXUP_SQL);
    // Backups made before schema 9 hold the old automatic trip tags; now trip_id means a hand pick (see V9).
    if ((Number(data.schema) || 1) < 9) await db.execAsync(TRIP_TAGS_FIXUP_SQL);
  });
  return n;
}

export async function exportCsv(db: SQLiteDatabase) {
  const [txns, cats, accs] = await Promise.all([listTransactions(db), listCategories(db), listAccounts(db, true)]);
  const cat = new Map(cats.map((c) => [c.id, c.name]));
  const acc = new Map(accs.map((a) => [a.id, a.name]));
  const rows = txns.map((t) => [
    t.date,
    t.time ?? '',
    t.type,
    (t.type === 'expense' ? -t.amount : t.amount) / 100,
    t.currency,
    acc.get(t.account_id) ?? '',
    t.to_account_id ? acc.get(t.to_account_id) ?? '' : '',
    t.category_id ? cat.get(t.category_id) ?? '' : '',
    t.merchant,
    t.note ?? '',
    t.source,
  ]);
  const csv = toCsv(['Date', 'Time', 'Type', 'Amount', 'Currency', 'Account', 'To account', 'Category', 'Merchant', 'Note', 'Source'], rows);
  await writeAndShare(`moneyrecord-transactions-${today()}.csv`, csv, 'text/csv');
}
