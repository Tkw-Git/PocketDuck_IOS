import { describe, expect, it } from 'vitest';
import { EXTERNAL_GRACE_MS, lockHint, parseLockAfter, shouldLock } from './appLock';

const base = { enabled: true, lockAfter: 60 as const, leftAt: 1_000_000, external: false };

describe('app lock', () => {
  it('locks only after the chosen time away', () => {
    expect(shouldLock({ ...base, now: base.leftAt + 59_000 })).toBe(false);
    expect(shouldLock({ ...base, now: base.leftAt + 60_000 })).toBe(true);
    expect(shouldLock({ ...base, lockAfter: 0, now: base.leftAt + 1 })).toBe(true);
    expect(shouldLock({ ...base, lockAfter: 300, now: base.leftAt + 120_000 })).toBe(false);
  });
  it('never locks when off or when the app never left', () => {
    expect(shouldLock({ ...base, enabled: false, now: base.leftAt + 999_999 })).toBe(false);
    expect(shouldLock({ ...base, leftAt: null, now: 5 })).toBe(false);
  });
  it("doesn't lock after the app's own camera, picker or share menu, up to 10 minutes", () => {
    expect(shouldLock({ ...base, lockAfter: 0, external: true, now: base.leftAt + 120_000 })).toBe(false);
    expect(shouldLock({ ...base, lockAfter: 0, external: true, now: base.leftAt + EXTERNAL_GRACE_MS })).toBe(true);
  });
  it('reads the stored timing, defaulting to 1 minute', () => {
    expect(parseLockAfter('0')).toBe(0);
    expect(parseLockAfter('300')).toBe(300);
    expect(parseLockAfter(null)).toBe(60);
    expect(parseLockAfter('45')).toBe(60);
  });
  it('explains what unlocks the app', () => {
    expect(lockHint('none')).toMatch(/screen lock/);
    expect(lockHint('biometric')).toMatch(/fingerprint or face/);
  });
});
