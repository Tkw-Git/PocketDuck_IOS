import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { ShareIntentProvider } from 'expo-share-intent';
import { ShareInbox, ShareUriCatcher } from '../ui/ShareInbox';
import { migrate } from '../db/schema';
import { colors } from '../ui/theme';
import { installWebAlert } from '../ui/webAlert';
import { ToastHost } from '../ui/toast';
import { ThemeRoot } from '../ui/ThemeRoot';
import { AppLock } from '../ui/AppLock';
import { NotifInbox } from '../ui/NotifInbox';
import { RecurringRunner } from '../ui/RecurringRunner';
import { initCrashReporting, withCrashReporting } from '../services/crash';
import { DB_NAME, registerDailyTask } from '../services/background';

initCrashReporting();
installWebAlert();

function RootLayout() {
  useEffect(() => {
    registerDailyTask();
  }, []);
  return (
    <ShareIntentProvider>
      <ShareUriCatcher />
      <SQLiteProvider databaseName={DB_NAME} onInit={migrate}>
        <ThemeRoot>
        <ShareInbox />
        <AppStack />
        <ToastHost />
        <NotifInbox />
        <RecurringRunner />
        <AppLock />
        </ThemeRoot>
      </SQLiteProvider>
    </ShareIntentProvider>
  );
}

/** The screen stack. Its own component so header colours are re-read when the theme changes. */
function AppStack() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '700', color: colors.text },
        headerTintColor: colors.primary,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {/* Full screen on iOS: as a swipe-down page sheet, this keypad screen (built full-screen with its own
          header and safe-area padding, as on Android) shifted under taps. */}
      <Stack.Screen name="txn/[id]" options={{ title: 'Transaction', headerShown: false, presentation: Platform.OS === 'ios' ? 'fullScreenModal' : 'modal' }} />
      <Stack.Screen name="review" options={{ title: 'Review queue' }} />
      <Stack.Screen name="receipts" options={{ title: 'Receipts' }} />
      <Stack.Screen name="accounts" options={{ title: 'Accounts' }} />
      <Stack.Screen name="account/[id]" options={{ title: 'Account' }} />
      <Stack.Screen name="categories" options={{ title: 'Categories' }} />
      <Stack.Screen name="budgets" options={{ title: 'Budgets' }} />
      <Stack.Screen name="holding/new" options={{ title: 'Add holding', presentation: 'modal' }} />
      <Stack.Screen name="holding/[id]" options={{ title: 'Holding' }} />
      <Stack.Screen name="trade" options={{ title: 'Add trade', presentation: 'modal' }} />
      <Stack.Screen name="asset-value" options={{ title: 'Update value', presentation: 'modal' }} />
      <Stack.Screen name="account-edit" options={{ title: 'Account', presentation: 'modal' }} />
      <Stack.Screen name="scan-balance" options={{ title: 'Scan balance' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Screen name="import" options={{ title: 'Import' }} />
      <Stack.Screen name="advanced-import" options={{ title: 'Advanced import' }} />
      <Stack.Screen name="import-export" options={{ title: 'Import & export' }} />
      <Stack.Screen name="scan" options={{ title: 'Scan' }} />
      <Stack.Screen name="check" options={{ title: 'Check bill' }} />
      <Stack.Screen name="inbox" options={{ title: 'Scanning' }} />
      <Stack.Screen name="split" options={{ title: 'Split bill' }} />
      <Stack.Screen name="people" options={{ title: 'Split & debts' }} />
      <Stack.Screen name="person/[id]" options={{ title: 'Person' }} />
      <Stack.Screen name="payment-qr" options={{ title: 'Payment QR' }} />
      <Stack.Screen name="bank-notifications" options={{ title: 'Bank notifications' }} />
      <Stack.Screen name="trips" options={{ title: 'Trips' }} />
      <Stack.Screen name="trip/[id]" options={{ title: 'Trip' }} />
      <Stack.Screen name="trip-edit" options={{ title: 'Trip' }} />
      <Stack.Screen name="trip-report" options={{ title: 'Trip report' }} />
      <Stack.Screen name="goals" options={{ title: 'Savings goals' }} />
      <Stack.Screen name="goal/[id]" options={{ title: 'Goal' }} />
      <Stack.Screen name="goal-edit" options={{ title: 'Goal' }} />
      <Stack.Screen name="recurring" options={{ title: 'Repeating' }} />
    </Stack>
  );
}

export default withCrashReporting(RootLayout);
