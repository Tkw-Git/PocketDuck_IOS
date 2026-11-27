// Home shortcuts: the screens people reach for most, one tap from the first screen.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import { addDays, dayLabel, today } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { Button, Empty, Icon, ListRow } from './components';
import { sheetStyles } from './DateSheet';
import { loadLookups, type Lookups } from './hooks';
import { MASK, useAmountsHidden } from './privacy';
import { colors, radius, space, themedSheet, type } from './theme';

type Action = { key: string; label: string; icon: string; onPress: () => void; badge?: number };

/** A grid of round shortcuts. Split bill opens a picker of recent expenses; the rest open their screen. */
export function QuickActions({ pending }: { pending: number }) {
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const [splitOpen, setSplitOpen] = useState(false);
  const go = (path: Href) => () => router.push(path);
  const actions: Action[] = [
    { key: 'add', label: 'Add', icon: 'add', onPress: go({ pathname: '/txn/[id]', params: { id: 'new', type: 'expense' } }) },
    { key: 'scan', label: 'Scan bill', icon: 'scan-outline', onPress: go('/scan') },
    { key: 'split', label: 'Split bill', icon: 'people-outline', onPress: () => setSplitOpen(true) },
    { key: 'review', label: 'Review', icon: 'checkmark-done-outline', onPress: go('/review'), badge: pending },
    { key: 'goals', label: 'Goals', icon: 'flag-outline', onPress: go('/goals') },
    { key: 'trips', label: 'Trips', icon: 'airplane-outline', onPress: go('/trips') },
    { key: 'budgets', label: 'Budgets', icon: 'pie-chart-outline', onPress: go('/budgets') },
    { key: 'repeat', label: 'Repeating', icon: 'repeat', onPress: go('/recurring') },
  ];
  // Four across normally; three when the system font is large so the labels still fit.
  const width = fontScale >= 1.5 ? '33.333%' : '25%';
  return (
    <View style={st.card}>
      <View style={st.grid}>
        {actions.map((a) => (
          <Pressable
            key={a.key}
            accessibilityRole="button"
            accessibilityLabel={a.badge ? `${a.label}, ${a.badge} waiting` : a.label}
            onPress={a.onPress}
            android_ripple={{ color: colors.keyPressed, borderless: false }}
            style={[st.tile, { width }]}
          >
            <View style={st.iconWrap}>
              <Icon name={a.icon} size={22} color={colors.primary} />
              {a.badge ? (
                <View style={st.badge}>
                  <Text style={st.badgeText}>{a.badge > 99 ? '99+' : a.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={st.label} numberOfLines={2}>
              {a.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {/* Mounted only while open, so every open loads a fresh list. */}
      {splitOpen ? <SplitPicker onClose={() => setSplitOpen(false)} /> : null}
    </View>
  );
}

/** "Split which bill?": expenses from the last 30 days that are not split yet. */
function SplitPicker({ onClose }: { onClose: () => void }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const hidden = useAmountsHidden();
  const [state, setState] = useState<{ list: repo.Txn[]; lk: Lookups } | 'loading' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setState('loading');
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    let live = true;
    Promise.all([repo.listTransactions(db, { type: 'expense', from: addDays(today(), -30), limit: 60 }), loadLookups(db)])
      .then(([txns, lk]) => live && setState({ list: txns.filter((t) => !t.split_id).slice(0, 25), lk }))
      .catch(() => live && setState('error'));
    return () => {
      live = false;
    };
  }, [db, attempt]);

  const open = (path: Href) => {
    onClose();
    router.push(path);
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={sheetStyles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={sheetStyles.sheet}>
        <View style={sheetStyles.handle} />
        <View style={st.head}>
          <View style={{ flex: 1 }}>
            <Text style={st.title}>Split which bill?</Text>
            <Text style={st.caption}>Expenses from the last 30 days</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={st.close}>
            <Icon name="close" size={20} color={colors.sub} />
          </Pressable>
        </View>

        {state === 'loading' ? (
          <View style={st.center} accessibilityRole="progressbar" accessibilityLabel="Loading">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : state === 'error' ? (
          <Empty icon="alert-circle-outline" text="Couldn't load your bills." action={<Button title="Try again" kind="secondary" icon="refresh" onPress={retry} />} />
        ) : state.list.length ? (
          <ScrollView style={st.list} keyboardShouldPersistTaps="handled">
            {state.list.map((t) => {
              const cat = t.category_id ? state.lk.category.get(t.category_id) : undefined;
              const name = t.merchant || cat?.name || 'Expense';
              return (
                <ListRow
                  key={t.id}
                  icon={cat?.icon || 'receipt-outline'}
                  iconColor={cat?.color || colors.muted}
                  title={name}
                  subtitle={[dayLabel(t.date), t.merchant && cat ? cat.name : null].filter(Boolean).join(' · ')}
                  right={<Text style={st.amount}>{hidden ? MASK : formatMoney(t.amount)}</Text>}
                  onPress={() => open({ pathname: '/split', params: { txn: t.id } })}
                />
              );
            })}
          </ScrollView>
        ) : (
          <Empty icon="receipt-outline" text="No expenses to split from the last 30 days. Add the bill first, then split it." />
        )}

        <Button title="See Split & debts" kind="secondary" icon="people-outline" onPress={() => open('/people')} style={{ marginTop: space.md }} />
      </View>
    </Modal>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingVertical: space.sm, marginBottom: space.md, overflow: 'hidden' },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    tile: { alignItems: 'center', gap: 6, paddingVertical: space.sm, paddingHorizontal: 2, minHeight: 76 },
    iconWrap: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
    badge: { position: 'absolute', top: -4, right: -8, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.card },
    badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
    label: { ...type.caption, color: colors.text, fontWeight: '600', textAlign: 'center' },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
    title: { ...type.title, color: colors.text },
    caption: { ...type.caption, color: colors.sub },
    close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
    center: { paddingVertical: space.xl, alignItems: 'center' },
    list: { maxHeight: 420 },
    amount: { ...type.bodyStrong, color: colors.expense, fontVariant: ['tabular-nums'] },
  }),
);
