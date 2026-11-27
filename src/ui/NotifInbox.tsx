// Pulls bank / e-wallet notifications caught by the native listener into the Review queue
// when the app opens, whenever it comes back to the foreground, and as soon as one is caught while it is open.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ingestNotifications, reconnectListener } from '../services/notifications';
import { onCaptured } from '../../modules/notification-capture';
import { toast } from './toast';

export function NotifInbox() {
  const db = useSQLiteContext();
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pull = () =>
      ingestNotifications(db)
        .then((n) => {
          if (n && AppState.currentState === 'active') toast(`${n} new from bank notifications`, 'ok', { label: 'Review', onPress: () => router.push('/review') });
        })
        .catch(() => undefined);
    // The phone may have stopped the listener while PocketDuck was in the background: connect it again each time.
    reconnectListener();
    pull();
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      reconnectListener();
      pull();
    });
    // Caught while PocketDuck is open (the bank's alert often comes a few seconds after you pay).
    // Wait a moment so two alerts for one payment are read together.
    const off = onCaptured(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        pull();
      }, 1500);
    });
    return () => {
      sub.remove();
      off();
      if (timer) clearTimeout(timer);
    };
  }, [db, router]);
  return null;
}
