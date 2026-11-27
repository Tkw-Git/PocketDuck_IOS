// Daily background job: refresh live prices and write today's net-worth snapshot,
// so the chart gets a point even on days the app isn't opened.
// The OS decides the exact time (minimumInterval is a floor, not a schedule).
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { openDatabaseAsync } from 'expo-sqlite';
import { Platform } from 'react-native';
import { migrate } from '../db/schema';
import { refreshPrices, takeSnapshot } from './networth';
import { ingestNotifications, reconnectListener } from './notifications';
import { runDueRecurring } from './recurring';
import { isResettingData } from './resetState';

export const DAILY_TASK = 'moneyrecord-daily-networth';
export const DB_NAME = 'moneyrecord.db';

// Must be defined at module scope (it runs without any React tree).
TaskManager.defineTask(DAILY_TASK, async () => {
  try {
    if (isResettingData()) return BackgroundTask.BackgroundTaskResult.Success;
    const db = await openDatabaseAsync(DB_NAME);
    await migrate(db);
    try {
      reconnectListener(); // if the phone stopped the bank-notification listener, start it again
    } catch {
      // ignore
    }
    await ingestNotifications(db).catch(() => 0); // bank notifications caught while the app was closed
    await runDueRecurring(db).catch(() => []); // salary on payday even if the app isn't opened
    await refreshPrices(db, true).catch(() => null); // offline: snapshot uses cached prices
    if (!isResettingData()) await takeSnapshot(db);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Registers the daily job once. Safe to call on every launch; does nothing on web. */
export async function registerDailyTask() {
  if (Platform.OS === 'web') return;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (await TaskManager.isTaskRegisteredAsync(DAILY_TASK)) return;
    await BackgroundTask.registerTaskAsync(DAILY_TASK, { minimumInterval: 24 * 60 });
  } catch {
    // Background work is a nice-to-have; the Net Worth tab still refreshes on open.
  }
}
