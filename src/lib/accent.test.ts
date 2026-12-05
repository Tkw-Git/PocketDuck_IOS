import { describe, expect, it } from 'vitest';
import { ACCENT_IDS, accentColors, contrast, DEFAULT_ACCENT, mix, parseAccent } from './accent';

const CARD = { light: '#FFFFFF', dark: '#18201D' } as const;
const BG = { light: '#F5F7F6', dark: '#0E1412' } as const;

describe('accent', () => {
  it('parses stored values and falls back to green', () => {
    expect(parseAccent('blue')).toBe('blue');
    expect(parseAccent(null)).toBe(DEFAULT_ACCENT);
    expect(parseAccent('toString')).toBe(DEFAULT_ACCENT);
    expect(parseAccent('nope')).toBe('green');
  });

  it('keeps the original green exactly', () => {
    expect(accentColors('green', 'light', CARD.light)).toEqual({ primary: '#1F7A5A', primarySoft: '#E3F2EC', keyPressed: '#DCEBE5' });
    expect(accentColors('green', 'dark', CARD.dark).primarySoft).toBe('#183B2F');
  });

  it('mixes colours', () => {
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#123456', '#FFFFFF', 1)).toBe('#123456');
  });

  for (const id of ACCENT_IDS) {
    for (const scheme of ['light', 'dark'] as const) {
      it(`${id} (${scheme}) stays readable`, () => {
        const c = accentColors(id, scheme, CARD[scheme]);
        // White labels on primary buttons / selected chips (≥3:1 for bold UI text; the original dark green is ~3.4).
        expect(contrast('#FFFFFF', c.primary)).toBeGreaterThanOrEqual(3);
        // Primary as text/icons on its soft tint, a card and the page background.
        expect(contrast(c.primary, c.primarySoft)).toBeGreaterThanOrEqual(3);
        expect(contrast(c.primary, CARD[scheme])).toBeGreaterThanOrEqual(3);
        expect(contrast(c.primary, BG[scheme])).toBeGreaterThanOrEqual(3);
      });
    }
  }
});
