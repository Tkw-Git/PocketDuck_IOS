// App lock: settings, the phone's unlock prompt, and hiding the app in Recents (Android FLAG_SECURE).
import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import * as repo from '../db/repo';
import { parseLockAfter, type LockAfter, type LockLevel } from '../lib/appLock';

export interface LockSettings {
  enabled: boolean;
  lockAfter: LockAfter;
  hideRecents: boolean;
}

const KEYS = { enabled: 'lock_enabled', lockAfter: 'lock_after', hideRecents: 'lock_hide_recents' };

let current: LockSettings = { enabled: false, lockAfter: 60, hideRecents: true };
const listeners = new Set<(s: LockSettings) => void>();

export function onLockSettings(l: (s: LockSettings) => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export async function loadLock(db: SQLiteDatabase): Promise<LockSettings> {
  const [enabled, after, hide] = await Promise.all([repo.getSetting(db, KEYS.enabled), repo.getSetting(db, KEYS.lockAfter), repo.getSetting(db, KEYS.hideRecents)]);
  current = { enabled: enabled === '1', lockAfter: parseLockAfter(after), hideRecents: hide !== '0' };
  await applyRecents(current);
  return current;
}

export async function saveLock(db: SQLiteDatabase, patch: Partial<LockSettings>): Promise<LockSettings> {
  current = { ...current, ...patch };
  await repo.setSetting(db, KEYS.enabled, current.enabled ? '1' : '0');
  await repo.setSetting(db, KEYS.lockAfter, String(current.lockAfter));
  await repo.setSetting(db, KEYS.hideRecents, current.hideRecents ? '1' : '0');
  await applyRecents(current);
  listeners.forEach((l) => l(current));
  return current;
}

/** Blank preview in Recents (and no screenshots of PocketDuck) while the lock is on. */
async function applyRecents(s: LockSettings) {
  if (Platform.OS !== 'android') return;
  try {
    if (s.enabled && s.hideRecents) await ScreenCapture.preventScreenCaptureAsync('app-lock');
    else await ScreenCapture.allowScreenCaptureAsync('app-lock');
  } catch {
    // not in this build
  }
}

/** What can unlock the app on this phone. */
export async function lockLevel(): Promise<LockLevel> {
  if (Platform.OS === 'web') return 'none';
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level >= LocalAuthentication.SecurityLevel.BIOMETRIC_WEAK) return 'biometric';
    if (level === LocalAuthentication.SecurityLevel.SECRET) return 'secret';
    return 'none';
  } catch {
    return 'none';
  }
}

// The PIN / pattern screen is a separate Android screen, so the app briefly leaves the foreground while it shows.
// Those moments must not count as "left the app".
let authing = false;
export const isAuthenticating = () => authing;

export async function unlockWithPhone(): Promise<{ ok: boolean; error?: string }> {
  authing = true;
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock PocketDuck', cancelLabel: 'Cancel', disableDeviceFallback: false });
    if (r.success) return { ok: true };
    return { ok: false, error: r.error === 'user_cancel' || r.error === 'system_cancel' || r.error === 'app_cancel' ? undefined : r.error };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  } finally {
    // Leave the flag on until the app is active again (the AppState change arrives after the promise).
    setTimeout(() => {
      authing = false;
    }, 1500);
  }
}

// PocketDuck opening the camera, document scanner, a file picker or the share sheet is not "leaving".
let externalAt = 0;
/** Call just before opening another app's screen from PocketDuck. */
export function expectExternal() {
  externalAt = Date.now();
}
/** True once per return, if the last trip out was one PocketDuck started. */
export function takeExternal(leftAt: number): boolean {
  const was = externalAt > 0 && leftAt - externalAt < 5000 && leftAt >= externalAt - 1000;
  externalAt = 0;
  return was;
}
