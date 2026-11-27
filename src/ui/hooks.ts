import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { listAccounts, listCategories, type Account, type Category } from '../db/repo';
import { onDataChanged } from '../lib/dataEvents';

/** Load data every time the screen gains focus. `reload()` re-runs it on demand. */
export function useFocusData<T>(loader: (db: SQLiteDatabase) => Promise<T>, deps: unknown[] = []) {
  const db = useSQLiteContext();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const depKey = JSON.stringify(deps);
  const run = useCallback(async () => {
    const n = ++seq.current;
    try {
      const v = await loader(db);
      if (n === seq.current) {
        setData(v);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, depKey]);
  useFocusEffect(
    useCallback(() => {
      run();
      // While this screen is open, reload when records are added elsewhere (bank notifications, shares).
      return onDataChanged(() => {
        run();
      });
    }, [run]),
  );
  return { data, error, reload: run, db };
}

export interface Lookups {
  accounts: Account[];
  categories: Category[];
  account: Map<string, Account>;
  category: Map<string, Category>;
}

export async function loadLookups(db: SQLiteDatabase): Promise<Lookups> {
  const [accounts, categories] = await Promise.all([listAccounts(db, true), listCategories(db)]);
  return {
    accounts,
    categories,
    account: new Map(accounts.map((a) => [a.id, a])),
    category: new Map(categories.map((c) => [c.id, c])),
  };
}
