// App colours with a light and a dark palette.
//
// `colors` is "live": each property reads the active palette, so `colors.card` used while rendering always
// matches the current theme. Styles made with `themedSheet` are rebuilt (and cached) per theme the same way.
// The chosen accent (primary, primarySoft, keyPressed) is laid over either palette; see lib/accent.ts.
// The root (ThemeRoot) remounts the screens when the theme changes, so everything re-renders with the new values.

import type { TextStyle } from 'react-native';
import { accentColors, DEFAULT_ACCENT, type AccentId } from '../lib/accent';

export type Scheme = 'light' | 'dark';
export type ThemeMode = Scheme | 'system';

const light = {
  bg: '#F5F7F6',
  card: '#FFFFFF',
  text: '#16211D',
  sub: '#5E6B66',
  faint: '#9AA5A0',
  /** Chart fills and icons that must stay visible (≥3:1 on a card); `faint` is for decoration only. */
  muted: '#7D8A85',
  line: '#E3E8E6',
  primary: '#1F7A5A',
  primarySoft: '#E3F2EC',
  income: '#1F8A4C',
  expense: '#C2412D',
  warn: '#D98A00',
  danger: '#C2412D',
  transfer: '#3E7CB1',
  /** Pressed rows, round icon buttons. */
  pressed: '#F0F3F2',
  /** Keypad keys, calendar cells, quiet fills. */
  keyBg: '#F3F6F5',
  keyPressed: '#DCEBE5',
  /** Segmented control track. */
  segment: '#E8EDEB',
  dangerSoft: '#FBEAE7',
  warnSoft: '#FFF4DE',
  warnText: '#8A5A00',
  toastBg: '#16211D',
  backdrop: '#00000066',
};

export type Palette = typeof light;

const dark: Palette = {
  bg: '#0E1412',
  card: '#18201D',
  text: '#E6EDEA',
  sub: '#A0ADA8',
  faint: '#6C7975',
  muted: '#7C8984',
  line: '#29332F',
  primary: '#2A9D72',
  primarySoft: '#183B2F',
  income: '#4CC38A',
  expense: '#F07A63',
  warn: '#E8A33A',
  danger: '#F07A63',
  transfer: '#71A9DD',
  pressed: '#222C28',
  keyBg: '#1F2825',
  keyPressed: '#24493B',
  segment: '#232D29',
  dangerSoft: '#3B211C',
  warnSoft: '#3A2E15',
  warnText: '#F2C46B',
  toastBg: '#2C3934',
  backdrop: '#000000AA',
};

const PALETTES: Record<Scheme, Palette> = { light, dark };

let scheme: Scheme = 'light';
let accent: AccentId = DEFAULT_ACCENT;
const listeners = new Set<() => void>();

/** Cache key for everything that depends on the theme. */
const themeKey = () => `${scheme}-${accent}`;
const resolved: Record<string, Palette> = {};
/** The active palette: the mode's palette with the chosen accent laid over it. */
function active(): Palette {
  return (resolved[themeKey()] ??= { ...PALETTES[scheme], ...accentColors(accent, scheme, PALETTES[scheme].card) });
}

export function currentScheme(): Scheme {
  return scheme;
}

export function currentAccent(): AccentId {
  return accent;
}

/** Switch palettes. Called by ThemeRoot; screens re-render because ThemeRoot remounts them. */
export function setScheme(next: Scheme) {
  if (next === scheme) return;
  scheme = next;
  listeners.forEach((l) => l());
}

/** Switch the accent colour. Called by ThemeRoot, the same way as `setScheme`. */
export function setAccent(next: AccentId) {
  if (next === accent) return;
  accent = next;
  listeners.forEach((l) => l());
}

export function subscribeScheme(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Live colours: every read returns the active palette's value. */
export const colors = {} as Palette;
for (const key of Object.keys(light) as (keyof Palette)[]) {
  Object.defineProperty(colors, key, { enumerable: true, get: () => active()[key] });
}

/**
 * Wrap a `StyleSheet.create(...)` factory so it is built once per theme (mode + accent). The returned object has
 * the same keys; reading `st.card` while rendering gives the style for the active theme.
 */
export function themedSheet<T extends object>(factory: () => T): T {
  const cache: Record<string, T> = {};
  const get = () => (cache[themeKey()] ??= factory());
  const out = {} as T;
  for (const key of Object.keys(get()) as (keyof T)[]) {
    Object.defineProperty(out, key, { enumerable: true, get: () => get()[key] });
  }
  return out;
}

/**
 * Type roles (Material-style names). Pick a role instead of a raw size, so text scales with the system font
 * setting and stays consistent between screens. Used by Home first; other screens can move over as they are touched.
 */
export const type: Record<'label' | 'caption' | 'body' | 'bodyStrong' | 'title' | 'amount', TextStyle> = {
  /** Small-caps labels: INCOME, NOV 24 · TUE. */
  label: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  caption: { fontSize: 12 },
  body: { fontSize: 14 },
  bodyStrong: { fontSize: 14, fontWeight: '700' },
  title: { fontSize: 17, fontWeight: '800' },
  /** Headline money figure. */
  amount: { fontSize: 22, fontWeight: '800' },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 18 };

/** Categorical palette for charts (net-worth classes, category donut fallbacks). */
export const chartPalette = ['#1F7A5A', '#3E7CB1', '#E8833A', '#7E57C2', '#F2B632', '#C2569B', '#26A69A', '#8D6E63', '#78909C'];
