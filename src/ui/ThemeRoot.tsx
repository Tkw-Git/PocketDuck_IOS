import React, { useEffect, useSyncExternalStore } from 'react';
import { useColorScheme, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { colors, setScheme, type Scheme, type ThemeMode } from './theme';

// The chosen mode (Light / Dark / System), stored in settings as "theme_mode".
const KEY = 'theme_mode';
let mode: ThemeMode | null = null;
const listeners = new Set<() => void>();
let resetVersion = 0;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function readMode(db: SQLiteDatabase): ThemeMode {
  if (mode) return mode;
  try {
    const r = db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [KEY]);
    mode = r?.value === 'light' || r?.value === 'dark' || r?.value === 'system' ? r.value : 'system';
  } catch {
    mode = 'system';
  }
  return mode;
}

export function resetTheme() {
  mode = 'system';
  resetVersion++;
  listeners.forEach((l) => l());
}

/** [mode, setMode]. Changing it re-themes the whole app (and returns to the first screen). */
export function useThemeMode(): [ThemeMode, (m: ThemeMode) => void] {
  const db = useSQLiteContext();
  const m = useSyncExternalStore(subscribe, () => readMode(db));
  const set = (next: ThemeMode) => {
    mode = next;
    listeners.forEach((l) => l());
    db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [KEY, next]);
  };
  return [m, set];
}

/**
 * Applies the theme: picks the palette, themes navigation (headers, tab bar), the status bar and the
 * Android system bars. The `key` remounts the screens when the theme changes so every colour updates.
 */
export function ThemeRoot({ children }: { children: React.ReactNode }) {
  const [m] = useThemeMode();
  const reset = useSyncExternalStore(subscribe, () => resetVersion);
  const system = useColorScheme();
  const scheme: Scheme = m === 'system' ? (system === 'dark' ? 'dark' : 'light') : m;
  setScheme(scheme); // before the children render, so they read the right palette

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, [scheme]);

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    dark: scheme === 'dark',
    colors: { ...base.colors, primary: colors.primary, background: colors.bg, card: colors.bg, text: colors.text, border: colors.line, notification: colors.danger },
  };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View key={`${scheme}-${reset}`} style={{ flex: 1, backgroundColor: colors.bg }}>
        {children}
      </View>
    </ThemeProvider>
  );
}
