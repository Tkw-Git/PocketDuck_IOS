// Bank notification ingest against an in-memory SQLite (node:sqlite) and a fake phone-side queue.
// Checks that a notification only leaves the queue once it is saved, and is never added twice.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { MIGRATIONS } from '../db/schema';
import type { CapturedNotification } from '../../modules/notification-capture';

vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('./scan', () => ({ existingFor: async () => [] }));

// Fake native queue: peek returns what is there, ack removes ids.
const queue: CapturedNotification[] = [];
let ackWorks = true;
/** Runs once, right after the next peek (a notification arriving just after the queue was read). */
let afterPeek: (() => void) | null = null;
vi.mock('../../modules/notification-capture', () => ({
  captureAvailable: () => true,
  hasAccess: () => true,
  accessState: () => null,
  appLabel: () => null,
  seenPackages: () => ({}),
  postTestAlert: () => true,
  requestRebind: () => undefined,
  setAllowedPackages: () => undefined,
  peekQueue: () => {
    const out = queue.map((n) => ({ ...n }));
    const hook = afterPeek;
    afterPeek = null;
    hook?.();
    return out;
  },
  ackQueue: (ids: string[]) => {
    if (!ackWorks) return;
    for (const id of ids) {
      const i = queue.findIndex((n) => n.id === id);
      if (i >= 0) queue.splice(i, 1);
    }
  },
}));

// "BOOM" in the text makes reading that one notification fail.
vi.mock('../lib/notifParse', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/notifParse')>();
  return {
    ...real,
    parseNotification: (title: string, text: string) => {
      if (text.includes('BOOM')) throw new Error('reader crashed');
      return real.parseNotification(title, text);
    },
  };
});

const { ingestNotifications } = await import('./notifications');

const T = '2026-11-24T00:00:00.000Z';
const PKG = 'my.rytbank.app';

function openDb() {
  const db = new DatabaseSync(':memory:');
  for (const m of MIGRATIONS) db.exec(m);
  db.prepare('INSERT INTO accounts (id,name,type,created_at,updated_at) VALUES (?,?,?,?,?)').run('ryt', 'Ryt Bank', 'bank', T, T);
  db.prepare('INSERT INTO notif_apps (package,label,enabled,account_id,created_at,updated_at) VALUES (?,?,1,?,?,?)').run(PKG, 'Ryt Bank', 'ryt', T, T);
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
    async execAsync(sql: string) {
      db.exec(sql);
    },
    async runAsync(sql: string, params: (string | number | null)[] = []) {
      const r = db.prepare(sql).run(...params) as { changes: number | bigint; lastInsertRowid: number | bigint };
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getFirstAsync(sql: string, params: (string | number | null)[] = []) {
      return db.prepare(sql).get(...params) ?? null;
    },
    async getAllAsync(sql: string, params: (string | number | null)[] = []) {
      return db.prepare(sql).all(...params);
    },
  };
  return { db, sqlite: adapter as unknown as SQLiteDatabase };
}

const pending = (db: DatabaseSync) => db.prepare("SELECT payload FROM suggested_txns WHERE status = 'pending'").all() as { payload: string }[];

let at = Date.now() - 60 * 60_000; // an hour ago: too old to pair with each other as one transfer
const notif = (id: string, text: string): CapturedNotification => ({
  id,
  package: PKG,
  label: 'Ryt Bank',
  title: 'Payment',
  text,
  postedAt: (at += 60_000),
});

beforeEach(() => {
  queue.length = 0;
  ackWorks = true;
  afterPeek = null;
});

describe('ingestNotifications', () => {
  it('keeps going after one fails, and leaves only that one in the queue', async () => {
    const { db, sqlite } = openDb();
    queue.push(notif('a', 'You have paid RM12.50 to ZUS Coffee'), notif('b', 'BOOM RM5.00'), notif('c', 'You have paid RM8.00 to Tealive'));

    expect(await ingestNotifications(sqlite)).toBe(2);
    expect(pending(db)).toHaveLength(2);
    expect(queue.map((n) => n.id)).toEqual(['b']); // a and c are saved and acked; b waits for the next pull

    // The reader is fixed (here: the text no longer trips it) and the next pull picks b up.
    queue[0].text = 'You have paid RM5.00 to Mamak';
    expect(await ingestNotifications(sqlite)).toBe(1);
    expect(pending(db)).toHaveLength(3);
    expect(queue).toHaveLength(0);
  });

  it('does not add a notification twice when the app closed before the queue was acked', async () => {
    const { db, sqlite } = openDb();
    queue.push(notif('a', 'You have paid RM12.50 to ZUS Coffee'));
    ackWorks = false; // saved, but the app was killed before the ack reached the queue

    expect(await ingestNotifications(sqlite)).toBe(1);
    expect(queue).toHaveLength(1);

    ackWorks = true;
    expect(await ingestNotifications(sqlite)).toBe(0);
    expect(pending(db)).toHaveLength(1);
    expect(queue).toHaveLength(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM notif_log').get()).toEqual({ n: 1 });
  });

  it('reads the queue again when an alert lands while a pull is already running', async () => {
    const { db, sqlite } = openDb();
    queue.push(notif('a', 'You have paid RM12.50 to ZUS Coffee'));
    let second: Promise<number> | null = null;
    afterPeek = () => {
      // The pull has read the queue (only "a"); the listener queues "b" and the app asks for another pull.
      queue.push(notif('b', 'You have paid RM8.00 to Tealive'));
      second = ingestNotifications(sqlite);
    };
    const first = ingestNotifications(sqlite);

    expect(await first).toBe(2);
    expect(second).toBe(first); // joined the running pull instead of starting a new one
    expect(pending(db)).toHaveLength(2);
    expect(queue).toHaveLength(0);
  });

  it('acks notifications that are not payments, so they do not pile up', async () => {
    const { db, sqlite } = openDb();
    queue.push(notif('a', 'Your statement is ready'));
    expect(await ingestNotifications(sqlite)).toBe(0);
    expect(queue).toHaveLength(0);
    expect(pending(db)).toHaveLength(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM notif_log').get()).toEqual({ n: 1 });
  });
});
