// App lock rules (pure, unit-tested). The phone's own lock does the checking (fingerprint, face, PIN, pattern).

/** Seconds away from the app before it locks again. 0 = right away. */
export type LockAfter = 0 | 60 | 300;
export const LOCK_AFTER_OPTIONS: { value: LockAfter; label: string }[] = [
  { value: 0, label: 'Right away' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
];

export function parseLockAfter(v: string | null | undefined): LockAfter {
  if (v === null || v === undefined || v.trim() === '') return 60; // Number(null) is 0, which would mean "right away"
  const n = Number(v);
  return n === 0 || n === 60 || n === 300 ? n : 60;
}

/** Longest time a camera, file picker or share sheet opened from PocketDuck can keep it unlocked. */
export const EXTERNAL_GRACE_MS = 10 * 60_000;

export interface LockCheck {
  enabled: boolean;
  lockAfter: LockAfter;
  /** When the app went to the background (ms), or null if it never left. */
  leftAt: number | null;
  now: number;
  /** PocketDuck itself opened another screen (camera, scanner, picker, share sheet) just before leaving. */
  external: boolean;
}

/** Lock when coming back to the app? */
export function shouldLock(c: LockCheck): boolean {
  if (!c.enabled || c.leftAt === null) return false;
  const away = c.now - c.leftAt;
  if (c.external && away < EXTERNAL_GRACE_MS) return false;
  return away >= c.lockAfter * 1000;
}

export type LockLevel = 'biometric' | 'secret' | 'none';

/** Words for the Security card: what will unlock the app on this phone. */
export function lockHint(level: LockLevel): string {
  if (level === 'biometric') return 'Uses your fingerprint or face. If that fails, use your phone PIN or pattern.';
  if (level === 'secret') return 'Uses your phone PIN, pattern or password.';
  return 'Set a screen lock in Android settings first.';
}
