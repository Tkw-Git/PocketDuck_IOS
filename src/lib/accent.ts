// Accent (theme) colours the user can pick in Settings. Each accent has a light- and a dark-mode primary that
// carries white text (buttons, selected chips) and also reads as text/icons on a card; the soft tints are mixed
// from the primary and the card colour so they stay quiet behind `primary` text in both modes.

export type AccentId = 'green' | 'teal' | 'blue' | 'orange';

export type AccentColors = { primary: string; primarySoft: string; keyPressed: string };

type AccentDef = { label: string; light: string; dark: string; /** Hand-tuned tints (the original green). */ fixed?: { light: AccentColors; dark: AccentColors } };

export const DEFAULT_ACCENT: AccentId = 'green';

export const ACCENTS: Record<AccentId, AccentDef> = {
  green: {
    label: 'Green',
    light: '#1F7A5A',
    dark: '#2A9D72',
    fixed: {
      light: { primary: '#1F7A5A', primarySoft: '#E3F2EC', keyPressed: '#DCEBE5' },
      dark: { primary: '#2A9D72', primarySoft: '#183B2F', keyPressed: '#24493B' },
    },
  },
  teal: { label: 'Teal', light: '#0E7381', dark: '#2A9AA8' },
  blue: { label: 'Blue', light: '#2462B0', dark: '#4A8BD8' },
  orange: { label: 'Orange', light: '#B0520F', dark: '#D27A2E' },
};

export const ACCENT_IDS = Object.keys(ACCENTS) as AccentId[];

export function parseAccent(v: string | null | undefined): AccentId {
  return v && Object.hasOwn(ACCENTS, v) ? (v as AccentId) : DEFAULT_ACCENT;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Blend `a` over `b`: weight 1 gives `a`, 0 gives `b`. */
export function mix(a: string, b: string, weight: number): string {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const ch = (x: number, y: number) => Math.round(x * weight + y * (1 - weight)).toString(16).padStart(2, '0');
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`.toUpperCase();
}

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The accent colours for one mode. `card` is that mode's card colour, which the tints are mixed into. */
export function accentColors(id: AccentId, scheme: 'light' | 'dark', card: string): AccentColors {
  const def = ACCENTS[id];
  if (def.fixed) return def.fixed[scheme];
  const primary = def[scheme];
  return scheme === 'light'
    ? { primary, primarySoft: mix(primary, card, 0.12), keyPressed: mix(primary, card, 0.17) }
    : { primary, primarySoft: mix(primary, card, 0.22), keyPressed: mix(primary, card, 0.33) };
}
