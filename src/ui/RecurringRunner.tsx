// Adds due repeating records (salary on payday…) when the app opens or comes back, with Undo.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import { runDueRecurring } from '../services/recurring';
import { formatMoney } from '../lib/money';
import { toast } from './toast';

export function RecurringRunner() {
  const db = useSQLiteContext();
  const router = useRouter();
  useEffect(() => {
    const go = () =>
      runDueRecurring(db)
        .then((list) => {
          const added = list.filter((x) => x.txnIds.length);
          const queued = list.reduce((s, x) => s + x.queued, 0);
          if (added.length === 1) {
            const a = added[0];
            const times = a.txnIds.length > 1 ? ` ×${a.txnIds.length}` : '';
            toast(`${a.name} ${formatMoney(a.amount)}${times} added · repeats monthly`, 'ok', {
              label: 'Undo',
              onPress: () => {
                (async () => {
                  for (const id of a.txnIds) await repo.deleteTransaction(db, id);
                })();
              },
            });
          } else if (added.length > 1) {
            toast(`${added.length} repeating records added`, 'ok', { label: 'See', onPress: () => router.push('/recurring') });
          }
          if (queued) toast(`${queued} repeating record${queued > 1 ? 's' : ''} to check`, 'ok', { label: 'Review', onPress: () => router.push('/review') });
        })
        .catch(() => undefined);
    go();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') go();
    });
    return () => sub.remove();
  }, [db, router]);
  return null;
}
