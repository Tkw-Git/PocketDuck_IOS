// Accounts as a stack of colour cards (like cards in a wallet). Tap a card to pull it out:
// big balance, a 30-day line, and History · Move · Update. Tap it again to put it back.
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import Svg, { Polyline } from 'react-native-svg';
import * as repo from '../db/repo';
import type { AccountValue } from '../services/networth';
import { cardColor, readableOn } from '../lib/banks';
import { CLASS_LABEL } from '../lib/networth';
import { formatMoney } from '../lib/money';
import { formatCurrency, isForeign } from '../lib/currency';
import { Icon, Money } from './components';
import { ProviderBadge } from './BankLogo';
import { useAmountsHidden } from './privacy';
import { colors, radius, space, themedSheet } from './theme';

const CARD_RADIUS = radius.lg + 6;
// The next card covers the bottom corners of the one above and the full-width part just above them,
// so its own rounded top corners show the card behind, never the page: tucked cards sit flush at the sides.
const OVERLAP = CARD_RADIUS * 2 + 2;
const STRIP = 62 + OVERLAP; // height of a card tucked into the stack (62 of it shows)
const DURATION = 320;
const EASE = Easing.bezier(0.2, 0, 0, 1); // quick start, soft landing

/**
 * 0 -> 1 while `on` turns true, 1 -> 0 when it turns false. `mounted` stays true until the
 * closing animation ends, so the content slides away instead of vanishing first.
 */
function useOpenAnim(on: boolean) {
  const [v] = useState(() => new Animated.Value(on ? 1 : 0));
  const [prev, setPrev] = useState(on);
  const [mounted, setMounted] = useState(on);
  const [moving, setMoving] = useState(false);
  // `on` flipped: mount the content and mark it moving in this same render (no extra pass).
  if (prev !== on) {
    setPrev(on);
    setMoving(true);
    if (on) setMounted(true);
  }
  useEffect(() => {
    if (!moving) return;
    const a = Animated.timing(v, { toValue: on ? 1 : 0, duration: DURATION, easing: EASE, useNativeDriver: false });
    a.start(({ finished }) => {
      if (!finished) return;
      setMoving(false);
      if (!on) setMounted(false);
    });
    return () => a.stop();
  }, [on, moving, v]);
  return { v, mounted, moving };
}

export function AccountCards({
  title,
  label,
  list,
  debt = false,
  emptyText,
}: {
  title: string;
  /** Small line on each open card, e.g. "Cash & Bank". */
  label: string;
  list: AccountValue[];
  /** Loans and cards: show what is owed as a positive amount. */
  debt?: boolean;
  emptyText?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [folded, setFolded] = useState(false);
  const counted = list.filter((a) => a.account.include_in_networth);
  const total = counted.reduce((s, a) => s + (debt ? Math.max(0, -a.value) : a.value), 0);

  const fold = useOpenAnim(!folded);
  const [listH, setListH] = useState(0);
  const toggle = (id: string) => setOpen((o) => (o === id ? null : id));
  const spin = fold.v.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '0deg'] });

  return (
    <View style={{ marginBottom: space.lg }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !folded }}
        accessibilityLabel={`${title}, ${list.length} accounts`}
        onPress={() => setFolded((f) => !f)}
        style={st.head}
      >
        <View style={{ flex: 1 }}>
          <Text style={st.title}>{title}</Text>
          <Text style={st.count}>
            {list.length} account{list.length === 1 ? '' : 's'}
          </Text>
        </View>
        <Money cents={total} style={[st.total, debt && total ? { color: colors.expense } : !debt && total < 0 ? { color: colors.expense } : null]} />
        <Animated.View style={{ transform: [{ rotate: spin }] }}>
          <Icon name="chevron-up" size={20} color={colors.sub} />
        </Animated.View>
      </Pressable>
      {/* While folding, the list's height runs between 0 and its measured height; at rest it sizes itself. */}
      <Animated.View
        style={
          fold.moving
            ? { height: fold.v.interpolate({ inputRange: [0, 1], outputRange: [0, listH] }), opacity: fold.v, overflow: 'hidden' }
            : fold.mounted
              ? null
              : { height: 0, overflow: 'hidden' }
        }
      >
        {fold.mounted ? (
          <View onLayout={(e) => setListH(e.nativeEvent.layout.height)}>
            {list.length ? (
              list.map((a, i) => (
                <AccountCard key={a.account.id} a={a} label={label} debt={debt} open={open === a.account.id} first={i === 0} pinned={i === list.length - 1} onPress={() => toggle(a.account.id)} />
              ))
            ) : emptyText ? (
              <Text style={st.empty}>{emptyText}</Text>
            ) : null}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

function AccountCard({ a, label, debt, open: tapped, first, pinned, onPress }: { a: AccountValue; label: string; debt: boolean; open: boolean; first: boolean; /** The last card in the stack always shows in full, like the front card in a wallet. */ pinned: boolean; onPress: () => void }) {
  const open = tapped || pinned;
  const router = useRouter();
  const db = useSQLiteContext();
  const hidden = useAmountsHidden();
  const { width } = useWindowDimensions();
  const [series, setSeries] = useState<number[] | null>(null);
  const [fullH, setFullH] = useState(STRIP);
  const anim = useOpenAnim(open);
  const acc = a.account;
  const bg = cardColor(acc);
  const fg = readableOn(bg);
  const shown = debt ? Math.max(0, -a.value) : a.value;
  // A foreign account shows its own currency; its RM value goes on the line under the big number.
  const foreign = isForeign(a.currency);
  const money = hidden ? '••••' : foreign ? formatCurrency(a.native, a.currency) : formatMoney(shown);
  const rmLine = foreign && !hidden ? (a.rate ? `≈ ${formatMoney(a.value)} · ` : 'No rate yet · ') : '';

  useEffect(() => {
    if (!open) return;
    let alive = true;
    repo.accountSeries(db, acc.id, 30).then((v) => alive && setSeries(v)).catch(() => alive && setSeries([]));
    return () => {
      alive = false;
    };
    // a.value: reload after an Update so the line ends at the new balance.
  }, [open, db, acc.id, a.value]);

  const sub = !acc.include_in_networth
    ? 'Not counted in net worth'
    : acc.type === 'asset'
      ? `${CLASS_LABEL[a.cls]}${acc.interest_rate ? ` · ${acc.interest_rate}% p.a.` : ''}`
      : acc.type === 'credit' && acc.credit_due_day
        ? `Due day ${acc.credit_due_day}`
        : acc.type === 'loan' && acc.interest_rate
          ? `${acc.interest_rate}% a year`
          : label;

  const pill = (text: string, icon: string, go: () => void, solid = false) => (
    <Pressable
      key={text}
      accessibilityRole="button"
      accessibilityLabel={`${text} ${acc.name}`}
      onPress={go}
      style={({ pressed }) => [st.pill, solid ? { backgroundColor: '#fff' } : { backgroundColor: fg === '#FFFFFF' ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)' }, pressed && { opacity: 0.7 }]}
    >
      <Icon name={icon} size={14} color={solid ? '#1A1A1A' : fg} />
      <Text style={[st.pillText, { color: solid ? '#1A1A1A' : fg }]}>{text}</Text>
    </Pressable>
  );

  const lineW = width - space.lg * 2 - space.lg * 2;
  const lineH = 44;
  const pts = series && series.length >= 2 ? sparkPoints(series, lineW, lineH) : null;

  // The card's height runs from the tucked strip to the measured open card; its margins open a gap
  // above and below so the cards around it slide away instead of jumping.
  const height = anim.v.interpolate({ inputRange: [0, 1], outputRange: [STRIP, Math.max(STRIP, fullH)] });
  // The pinned last card stays tucked under the one above it; a card opened above it makes the gap itself.
  const marginTop = first ? 0 : pinned ? -OVERLAP : anim.v.interpolate({ inputRange: [0, 1], outputRange: [-OVERLAP, space.sm] });
  const marginBottom = pinned ? 0 : anim.v.interpolate({ inputRange: [0, 1], outputRange: [0, space.sm + OVERLAP] });
  const detailOpacity = anim.v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0, 1] });
  const detailShift = anim.v.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] });

  return (
    <Animated.View style={[st.card, { backgroundColor: bg, height, marginTop, marginBottom }]}>
      {/* The card body opens / closes it; the pills inside are their own buttons. */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={pinned ? undefined : { expanded: open }}
        accessibilityLabel={`${acc.name}, ${money}${debt ? ' owed' : ''}. ${pinned ? '' : open ? 'Tap to put back' : 'Tap to open'}`}
        onPress={pinned ? undefined : onPress}
        onLayout={(e) => setFullH(e.nativeEvent.layout.height)}
        style={st.body}
      >
        <View style={st.row}>
          <ProviderBadge account={acc} size={36} />
          <Text style={[st.name, { color: fg }]} numberOfLines={1}>
            {acc.name}
          </Text>
          <Text style={[st.small, { color: fg }]} numberOfLines={1}>
            {money}
          </Text>
        </View>

        {anim.mounted ? (
          <Animated.View style={{ opacity: detailOpacity, transform: [{ translateY: detailShift }] }}>
            <Text style={[st.big, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {money}
            </Text>
            <Text style={[st.sub, { color: fg }]}>
              {rmLine}
              {sub}
              {debt && a.value > 0 ? ' · in credit' : ''}
            </Text>
            {pts ? (
              <Svg width={lineW} height={lineH} style={{ marginTop: space.sm }}>
                <Polyline points={pts} fill="none" stroke={fg} strokeOpacity={0.85} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </Svg>
            ) : (
              // Keep the line's room while it loads so the card does not grow a second time.
              <View style={{ height: series === null ? lineH + space.sm : space.md }} />
            )}
            <View style={st.pills}>
              {pill('History', 'time-outline', () => router.push({ pathname: '/account/[id]', params: { id: acc.id } }))}
              {acc.type !== 'asset' ? pill('Move', 'swap-horizontal', () => router.push({ pathname: '/txn/[id]', params: { id: 'new', type: 'transfer', accountId: acc.id } })) : null}
              {pill('Update', 'create-outline', () => router.push({ pathname: '/account-edit', params: { id: acc.id } }), true)}
            </View>
          </Animated.View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

function sparkPoints(values: number[], w: number, h: number): string {
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.map((v, i) => `${pad + (i / (values.length - 1)) * (w - pad * 2)},${pad + (1 - (v - min) / span) * (h - pad * 2)}`).join(' ');
}

const st = themedSheet(() =>
  StyleSheet.create({
    head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm, paddingHorizontal: space.xs, minHeight: 48 },
    title: { fontSize: 18, fontWeight: '800', color: colors.text },
    count: { fontSize: 13, color: colors.sub, marginTop: 1 },
    total: { fontSize: 16, fontWeight: '800', color: colors.text },
    empty: { color: colors.sub, fontSize: 14, paddingHorizontal: space.xs, paddingVertical: space.sm },
    card: {
      borderRadius: CARD_RADIUS,
      overflow: 'hidden',
      shadowColor: '#000',
      shadowOpacity: 0.18,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: -2 },
      elevation: 4,
    },
    // Absolute so it keeps its natural height while the card around it is shorter (it gets measured).
    body: { position: 'absolute', top: 0, left: 0, right: 0, minHeight: STRIP, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    name: { flex: 1, fontSize: 17, fontWeight: '700' },
    small: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], maxWidth: '45%' },
    big: { fontSize: 34, fontWeight: '800', marginTop: space.md, fontVariant: ['tabular-nums'] },
    sub: { fontSize: 14, opacity: 0.8, marginTop: 2 },
    pills: { flexDirection: 'row', gap: space.sm, marginTop: space.md, justifyContent: 'flex-end', flexWrap: 'wrap' },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 40, borderRadius: 20 },
    pillText: { fontSize: 14, fontWeight: '700' },
  }),
);
