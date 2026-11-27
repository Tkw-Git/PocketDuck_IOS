import { useEffect, useSyncExternalStore } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';

// One app-wide "hide amounts" switch (the 👁 on Home). Stored in settings so it survives restarts.
const KEY = 'hide_amounts';
let hidden = false;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function resetAmountsVisibility() {
  hidden = false;
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export const MASK = 'RM ••••';

/** [hidden, toggle]. The first screen to use it loads the saved choice. */
export function useHideAmounts(): [boolean, () => void] {
  const db = useSQLiteContext();
  const value = useSyncExternalStore(subscribe, () => hidden);
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    repo.getSetting(db, KEY).then((v) => {
      hidden = v === '1';
      emit();
    });
  }, [db]);
  const toggle = () => {
    hidden = !hidden;
    emit();
    repo.setSetting(db, KEY, hidden ? '1' : '0');
  };
  return [value, toggle];
}

/** Read-only: true while amounts are hidden. */
export function useAmountsHidden(): boolean {
  return useSyncExternalStore(subscribe, () => hidden);
}
