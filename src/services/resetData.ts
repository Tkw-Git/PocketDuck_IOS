import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { SQLiteDatabase } from 'expo-sqlite';
import { resetCapture } from '../../modules/notification-capture';
import { clearUserRecords } from '../db/repo';
import { notifyDataChanged } from '../lib/dataEvents';
import { AI_KEY, DEEPSEEK_KEY, GROQ_KEY } from './ai';
import { takeCheck } from './checkSession';
import { pendingNotificationIngest, syncAllowed } from './notifications';
import { pendingRecurringRun } from './recurring';
import { pendingScanRun, scansWereCleared } from './scanQueue';
import { whileResettingData } from './resetState';

function clearLocalFiles() {
  const scans = new Directory(Paths.document, 'scans');
  if (scans.exists) scans.delete();
  for (const entry of Paths.cache.list()) {
    const scanCache = entry instanceof Directory && /^(ImageManipulator|ImagePicker|DocumentPicker|ExpoShareIntent)$/i.test(entry.name);
    const exportedFile = entry instanceof File && /^(moneyrecord-(backup|transactions)-|pdf-)/.test(entry.name);
    if (scanCache || exportedFile) entry.delete();
  }
}

export async function deleteAllData(db: SQLiteDatabase) {
  let cleared = false;
  let cleanupComplete = true;
  try {
    await whileResettingData(async () => {
      await Promise.allSettled([pendingNotificationIngest(), pendingRecurringRun(), pendingScanRun()]);
      resetCapture();
      await clearUserRecords(db);
      cleared = true;
      takeCheck();

      if (Platform.OS !== 'web') {
        const cleanup = await Promise.allSettled([
          SecureStore.deleteItemAsync(AI_KEY),
          SecureStore.deleteItemAsync(DEEPSEEK_KEY),
          SecureStore.deleteItemAsync(GROQ_KEY),
          Promise.resolve().then(clearLocalFiles),
        ]);
        cleanupComplete = cleanup.every((result) => result.status === 'fulfilled');
      }
    });
  } finally {
    if (cleared) {
      scansWereCleared();
      notifyDataChanged();
    } else {
      await syncAllowed(db).catch(() => undefined);
    }
  }
  return cleanupComplete;
}
