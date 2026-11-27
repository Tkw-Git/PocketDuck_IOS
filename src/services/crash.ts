// Crash reporting. Off unless a DSN is configured: set EXPO_PUBLIC_SENTRY_DSN (e.g. in app/.env).
// No personal data is sent: no default PII, and transaction/receipt contents are never attached.
import type React from 'react';
import * as Sentry from '@sentry/react-native';

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() || '';
export const crashReportingEnabled = DSN.length > 0;

export function initCrashReporting() {
  if (!crashReportingEnabled) return;
  Sentry.init({
    dsn: DSN,
    sendDefaultPii: false,
    enableAutoSessionTracking: true,
    tracesSampleRate: 0,
  });
}

/** Wraps the root component only when Sentry is on, so a missing DSN changes nothing. */
export function withCrashReporting(C: () => React.JSX.Element): () => React.JSX.Element {
  return crashReportingEnabled ? (Sentry.wrap(C as React.ComponentType<Record<string, unknown>>) as unknown as () => React.JSX.Element) : C;
}
