import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({}));

describe('theme engine', async () => {
  const { colors, setScheme, themedSheet, currentScheme } = await import('../ui/theme');

  it('colors follow the active palette', () => {
    setScheme('light');
    const lightCard = colors.card;
    setScheme('dark');
    expect(colors.card).not.toBe(lightCard);
    expect(currentScheme()).toBe('dark');
    setScheme('light');
    expect(colors.card).toBe(lightCard);
  });

  it('themed sheets rebuild per theme and keep their keys', () => {
    let builds = 0;
    const st = themedSheet(() => {
      builds++;
      return { box: { backgroundColor: colors.card }, text: { color: colors.text } };
    });
    setScheme('light');
    const a = st.box.backgroundColor;
    setScheme('dark');
    const b = st.box.backgroundColor;
    expect(a).not.toBe(b);
    expect(Object.keys(st)).toEqual(['box', 'text']);
    // Cached: reading again does not rebuild.
    const n = builds;
    void st.text;
    setScheme('light');
    void st.box;
    expect(builds).toBe(n);
    // Spreading reads the active theme's values.
    setScheme('dark');
    expect({ ...st }.box.backgroundColor).toBe(b);
    setScheme('light');
  });
});
