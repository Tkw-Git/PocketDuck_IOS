import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Category } from '../db/repo';
import { Icon } from './components';
import { sheetStyles } from './DateSheet';
import { colors, space, themedSheet } from './theme';

const COLS = 4;
/** Height of one tile row (circle + name + gap). The add screen uses it to fit as many rows as the space allows. */
export const CATEGORY_ROW_HEIGHT = 80;

type Tile = { kind: 'cat'; c: Category } | { kind: 'new' };

/**
 * Pages of round main-category tiles (4 across, `rows` down), swiped left and right, with page dots.
 * A main category that has sub-categories carries a small count badge; tapping it opens a sheet with the main
 * (under its own name) and its subs. A picked sub shows its name under the main's tile. The last tile is "+ New" when `onNew` is given.
 */
export function CategoryGrid({
  categories,
  kind,
  value,
  onChange,
  onNew,
  rows = 3,
  height,
  error,
}: {
  categories: Category[];
  kind: 'expense' | 'income';
  value: string | null;
  onChange: (id: string | null) => void;
  onNew?: () => void;
  rows?: number;
  /**
   * Space the grid may fill. When given, rows and tile size follow it: few categories get big tiles that fill the
   * space; many get as many rows as fit at a readable size, the rest on further pages. `rows` is then ignored.
   */
  height?: number;
  /** Highlight the grid: the user tried to save without a category. */
  error?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const scroller = useRef<ScrollViewInstance>(null);
  const insets = useSafeAreaInsets();
  // The main category whose sub-category sheet is open.
  const [sheetFor, setSheetFor] = useState<Category | null>(null);

  const mine = categories.filter((c) => c.kind === kind);
  const topIds = new Set(mine.filter((c) => !c.parent_id).map((c) => c.id));
  // A sub whose main category is missing (deleted, other kind) shows as a main tile, so it can still be picked.
  const tops = mine.filter((c) => !c.parent_id || !topIds.has(c.parent_id));
  const kidsOf = (id: string) => mine.filter((c) => c.parent_id === id && topIds.has(id));

  // The main tile shown as picked: the picked main, or the main of a picked sub.
  const picked = value ? mine.find((c) => c.id === value) : undefined;
  const openId = picked ? (picked.parent_id && topIds.has(picked.parent_id) ? picked.parent_id : picked.id) : null;

  const tiles: Tile[] = tops.map((c) => ({ kind: 'cat' as const, c }));
  if (onNew) tiles.push({ kind: 'new' });
  const fit = height && width ? fitGrid(width, height, tiles.length) : null;
  const per = COLS * Math.max(1, fit ? fit.rows : rows);
  const rowH = fit ? fit.rowH : CATEGORY_ROW_HEIGHT;
  const circle = fit ? fit.circle : 52;
  const circleStyle = { width: circle, height: circle, borderRadius: circle / 2 };
  const iconSize = Math.round(circle * 0.42);
  const nameSize = circle >= 64 ? 13 : 12;
  const pages: Tile[][] = [];
  for (let i = 0; i < tiles.length; i += per) pages.push(tiles.slice(i, i + per));

  // Open on the page that holds the selected category (editing, merchant memory, quick add).
  const selPage = Math.max(0, Math.floor(tiles.findIndex((t) => t.kind === 'cat' && t.c.id === openId) / per));
  // Again when the page size changes (rows fitted to the screen), since the selected tile may move to another page.
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    const key = `${openId}:${per}:${width}`;
    if (!width || !openId || jumped.current === key) return;
    jumped.current = key;
    scroller.current?.scrollTo({ x: selPage * width, animated: false }); // onScroll then updates the dots
    setPage(selPage);
  }, [width, openId, per, selPage]);
  // Fewer pages after rows grow or the type changes: move back onto the last page, so no blank page shows.
  const lastPage = Math.max(0, pages.length - 1);
  const shownPage = Math.min(page, lastPage);
  useEffect(() => {
    if (!width || page <= lastPage) return;
    scroller.current?.scrollTo({ x: lastPage * width, animated: false }); // onScroll then updates `page`
  }, [width, page, lastPage]);

  const goTo = (p: number) => {
    scroller.current?.scrollTo({ x: p * width, animated: true });
    setPage(p);
  };

  const renderTile = (t: Tile) => {
    if (t.kind === 'new') {
      return (
        <Pressable key="new" accessibilityRole="button" accessibilityLabel="New category" onPress={onNew} style={[st.tile, { height: rowH }]}>
          <View style={[st.circle, circleStyle, st.newCircle]}>
            <Icon name="add" size={iconSize + 2} color={colors.primary} />
          </View>
          <Text style={[st.name, { fontSize: nameSize, color: colors.primary }]} numberOfLines={1}>New</Text>
        </Pressable>
      );
    }
    const c = t.c;
    const n = kidsOf(c.id).length;
    const open = c.id === openId;
    const on = c.id === value;
    const tint = c.color || colors.primary;
    // A picked sub is named under its main's tile ("Petrol" under the Transport circle).
    const label = open && picked && picked.id !== c.id ? picked.name : c.name;
    return (
      <Pressable
        key={c.id}
        accessibilityRole="radio"
        accessibilityState={{ selected: open }}
        accessibilityLabel={`${c.name}${open && label !== c.name ? `: ${label}` : ''}${n ? `, ${n} sub-categories. Opens a list` : ''}`}
        // With subs: open the sheet to pick one. Without: tapping the picked category again clears it.
        onPress={() => (n ? setSheetFor(c) : onChange(on ? null : c.id))}
        style={({ pressed }) => [st.tile, { height: rowH }, pressed && { opacity: 0.75 }]}
      >
        <View style={[st.circle, circleStyle, { backgroundColor: tint + '1F' }, open && { borderColor: colors.primary, borderWidth: 2.5 }]}>
          <Icon name={c.icon || 'pricetag-outline'} size={iconSize} color={tint} />
          {n ? (
            <View style={[st.badge, open && { backgroundColor: colors.primary }]}>
              <Text style={[st.badgeText, open && { color: '#fff' }]}>{n}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[st.name, { fontSize: nameSize }, open && { color: colors.primary, fontWeight: '800' }]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  };

  const sheetKids = sheetFor ? kidsOf(sheetFor.id) : [];
  const pick = (id: string) => {
    onChange(id);
    setSheetFor(null);
  };

  return (
    <View style={[st.wrap, error && { borderColor: colors.danger, backgroundColor: colors.dangerSoft }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width ? (
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={32}
          onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {pages.map((p, pi) => (
            <View key={pi} style={[st.page, { width }]}>
              {p.map(renderTile)}
            </View>
          ))}
        </ScrollView>
      ) : null}
      {pages.length > 1 ? (
        <View style={st.dots}>
          {pages.map((_, i) => (
            <Pressable key={i} onPress={() => goTo(i)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Category page ${i + 1} of ${pages.length}`}>
              <View style={[st.dot, i === shownPage && st.dotOn]} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <Modal visible={!!sheetFor} animationType="slide" transparent onRequestClose={() => setSheetFor(null)}>
        <Pressable style={sheetStyles.backdrop} onPress={() => setSheetFor(null)} accessibilityLabel="Close" />
        <View style={[sheetStyles.sheet, { paddingBottom: Math.max(insets.bottom, space.md) + space.lg }]}>
          <View style={sheetStyles.handle} />
          <View style={st.sheetHead}>
            <Text style={st.sheetTitle}>{sheetFor?.name}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setSheetFor(null)} hitSlop={10} style={st.close}>
              <Icon name="close" size={20} color={colors.sub} />
            </Pressable>
          </View>
          <View style={st.page}>
            {sheetFor
              ? [sheetFor, ...sheetKids].map((k) => {
                  const on = k.id === value;
                  const general = k.id === sheetFor.id;
                  const tint = k.color || sheetFor.color || colors.primary;
                  return (
                    <Pressable
                      key={k.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={general ? `${k.name}, general` : k.name}
                      onPress={() => pick(k.id)}
                      style={({ pressed }) => [st.tile, { height: 92 }, pressed && { opacity: 0.75 }]}
                    >
                      <View style={[st.circle, st.sheetCircle, { backgroundColor: tint + '1F' }, on && { borderColor: colors.primary, borderWidth: 3 }]}>
                        <Icon name={k.icon || sheetFor.icon || 'pricetag-outline'} size={26} color={tint} />
                      </View>
                      <Text style={[st.name, { fontSize: 13 }, on && { color: colors.primary, fontWeight: '800' }]} numberOfLines={1}>
                        {k.name}
                      </Text>
                    </Pressable>
                  );
                })
              : null}
            {/* The picked category is in this group: a way to clear it (a tap on a tile with subs opens this sheet). */}
            {sheetFor && openId === sheetFor.id ? (
              <Pressable
                key="clear"
                accessibilityRole="button"
                accessibilityLabel="No category"
                onPress={() => {
                  onChange(null);
                  setSheetFor(null);
                }}
                style={({ pressed }) => [st.tile, { height: 92 }, pressed && { opacity: 0.75 }]}
              >
                <View style={[st.circle, st.sheetCircle, { borderStyle: 'dashed' }]}>
                  <Icon name="close" size={24} color={colors.sub} />
                </View>
                <Text style={[st.name, { fontSize: 13, color: colors.sub }]} numberOfLines={1}>
                  None
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Space under each circle for the gap and the name. */
const LABEL_H = 26;
const MIN_CIRCLE = 46;

/**
 * Rows and tile size for a grid that fills `height`. Rows are at least MIN_CIRCLE tall; when every category fits in
 * fewer rows, those rows (and circles) grow to fill the space, up to what the column width allows.
 */
export function fitGrid(width: number, height: number, count: number): { rows: number; rowH: number; circle: number } {
  const avail = Math.max(0, height - 16 - 16); // wrap padding + margin, page dots
  const minRow = MIN_CIRCLE + LABEL_H + 4;
  const maxCircle = Math.max(MIN_CIRCLE, Math.min(Math.floor(width / COLS) - 14, 76));
  const rowsFit = Math.max(1, Math.floor(avail / minRow));
  const rows = Math.min(rowsFit, Math.max(1, Math.ceil(count / COLS)));
  const rowH = Math.max(minRow, Math.min(maxCircle + LABEL_H + 10, Math.floor(avail / rows)));
  const circle = Math.max(MIN_CIRCLE, Math.min(maxCircle, rowH - LABEL_H - 6));
  return { rows, rowH, circle };
}

const st = themedSheet(() =>
  StyleSheet.create({
    wrap: { marginBottom: space.sm, borderRadius: 16, borderWidth: 1, borderColor: 'transparent', paddingVertical: 4 },
    page: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' },
    tile: { width: `${100 / COLS}%`, height: CATEGORY_ROW_HEIGHT, alignItems: 'center', paddingTop: 2, gap: 4 },
    circle: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
    newCircle: { borderStyle: 'dashed', borderColor: colors.primary, backgroundColor: colors.primarySoft },
    badge: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
    badgeText: { fontSize: 10, fontWeight: '800', color: colors.sub },
    name: { fontSize: 12, fontWeight: '600', color: colors.text, paddingHorizontal: 2, textAlign: 'center' },
    sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
    sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
    close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
    sheetCircle: { width: 62, height: 62, borderRadius: 31 },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 2 },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line },
    dotOn: { backgroundColor: colors.primary, width: 14 },
  }),
);
