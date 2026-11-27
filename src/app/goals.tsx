// Savings goals: progress, how much a month to stay on track, and finished ones.
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Empty, Icon, Money, Muted, ProgressBar, Screen } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { MASK, useAmountsHidden } from '../ui/privacy';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { listGoals } from '../services/goals';
import { formatMoney } from '../lib/money';
import { goalLine } from '../ui/goalText';

export default function Goals() {
  const router = useRouter();
  const hidden = useAmountsHidden();
  const { data, error, reload } = useFocusData((db) => listGoals(db));

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load your goals." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Screen>
    );
  }
  const active = data.filter((g) => g.status === 'active');
  const done = data.filter((g) => g.status === 'done');

  return (
    <Screen>
      <Button title="New goal" icon="add" onPress={() => router.push('/goal-edit')} style={{ marginBottom: space.lg }} />
      {!data.length ? <Empty icon="flag-outline" text="No goals yet. Save towards a trip, a phone or an emergency fund, and see how much to put aside each month." /> : null}
      {active.map((g) => (
        <Pressable
          key={g.id}
          accessibilityRole="button"
          accessibilityLabel={`${g.name}, ${Math.round(g.progress.pct * 100)} percent`}
          onPress={() => router.push({ pathname: '/goal/[id]', params: { id: g.id } })}
          style={({ pressed }) => [st.card, pressed && { opacity: 0.85 }]}
        >
          <View style={st.head}>
            <Icon name={g.progress.reached ? 'checkmark-circle' : 'flag'} size={18} color={g.progress.reached ? colors.income : colors.primary} />
            <Text style={st.name} numberOfLines={1}>{g.name}</Text>
            <Text style={st.pct}>{Math.round(g.progress.pct * 100)}%</Text>
          </View>
          <View style={st.amounts}>
            <Money cents={g.progress.saved} style={st.saved} />
            <Text style={st.of}>of {hidden ? MASK : formatMoney(g.target)}</Text>
          </View>
          <ProgressBar value={g.progress.pct} color={g.progress.reached ? colors.income : colors.primary} label={`${g.name} progress`} />
          <Muted style={{ marginTop: space.sm }}>
            {goalLine(g, hidden)}
            {g.accountName ? ` · follows ${g.accountName}` : ''}
          </Muted>
        </Pressable>
      ))}
      {done.length ? (
        <>
          <Text style={st.section}>Done</Text>
          {done.map((g) => (
            <Pressable key={g.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/goal/[id]', params: { id: g.id } })} style={st.doneRow}>
              <Icon name="checkmark-circle" size={18} color={colors.income} />
              <Text style={[st.name, { fontSize: 15 }]} numberOfLines={1}>{g.name}</Text>
              <Money cents={g.target} style={{ color: colors.sub, fontWeight: '600' }} />
            </Pressable>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    name: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.text },
    pct: { fontSize: 15, fontWeight: '700', color: colors.primary, fontVariant: ['tabular-nums'] },
    amounts: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, marginVertical: space.sm, flexWrap: 'wrap' },
    saved: { fontSize: 22, fontWeight: '800', color: colors.text },
    of: { fontSize: 15, color: colors.sub, fontVariant: ['tabular-nums'] },
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginTop: space.md, marginLeft: space.xs },
    doneRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 56, paddingHorizontal: space.lg, backgroundColor: colors.card, borderRadius: radius.md, marginBottom: space.sm },
  }),
);
