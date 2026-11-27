import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Category } from '../db/repo';
import { Icon } from './components';
import { colors, radius, space, themedSheet } from './theme';

const FIRST = 8; // tiles shown before "Show all"

/**
 * Two-column grid of category tiles (line icon in a tinted square). One tap picks.
 * Shows the first 8 top-level categories; "Show all" adds the rest and sub-categories.
 */
export function CategoryGrid({
  categories,
  kind,
  value,
  onChange,
  onNew,
}: {
  categories: Category[];
  kind: 'expense' | 'income';
  value: string | null;
  onChange: (id: string | null) => void;
  onNew?: () => void;
}) {
  const [all, setAll] = useState(false);
  const tops = categories.filter((c) => c.kind === kind && !c.parent_id);
  const kids = categories.filter((c) => c.kind === kind && c.parent_id);
  let shown: Category[] = all ? tops.flatMap((t) => [t, ...kids.filter((k) => k.parent_id === t.id)]) : tops.slice(0, FIRST);
  // Keep the selected category visible even when it is not in the first 8.
  const sel = categories.find((c) => c.id === value);
  if (!all && sel && !shown.some((c) => c.id === sel.id)) shown = [...shown.slice(0, FIRST - 1), sel];
  const more = tops.length > FIRST || kids.length > 0;

  return (
    <View style={{ marginBottom: space.md }}>
      <View style={st.grid}>
        {shown.map((c) => {
          const on = c.id === value;
          const tint = c.color || colors.primary;
          return (
            <Pressable
              key={c.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={c.name}
              onPress={() => onChange(on ? null : c.id)}
              style={({ pressed }) => [st.tile, on && { borderColor: colors.primary, backgroundColor: colors.primarySoft }, pressed && { opacity: 0.85 }]}
            >
              <View style={[st.icon, { backgroundColor: tint + '1F' }]}>
                <Icon name={c.icon || 'pricetag-outline'} size={16} color={tint} />
              </View>
              <Text style={[st.name, on && { color: colors.primary }]} numberOfLines={1}>
                {c.parent_id ? `↳ ${c.name}` : c.name}
              </Text>
              {on ? <Icon name="checkmark" size={16} color={colors.primary} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={st.links}>
        {more ? (
          <Pressable onPress={() => setAll((v) => !v)} hitSlop={8} accessibilityRole="button">
            <Text style={st.link}>{all ? 'Show less' : 'Show all categories'} {all ? '⌃' : '⌄'}</Text>
          </Pressable>
        ) : null}
        {onNew ? (
          <Pressable onPress={onNew} hitSlop={8} accessibilityRole="button">
            <Text style={st.link}>+ New</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  icon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  links: { flexDirection: 'row', justifyContent: 'center', gap: space.lg, marginTop: space.sm },
  link: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  }),
);
