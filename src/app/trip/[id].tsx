// One trip: total in RM (and the local currency), per day, budget, breakdown by category or day, and its records.
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Empty, Icon, Money, Muted, ProgressBar, Screen, Segmented } from '../../ui/components';
import { loadLookups, useFocusData } from '../../ui/hooks';
import { TxnRow } from '../../ui/TxnRow';
import { MASK, useAmountsHidden } from '../../ui/privacy';
import { colors, space, themedSheet } from '../../ui/theme';
import { getTrip, tripTransactions } from '../../services/trips';
import { formatForeign, rateLabel, summariseTrip, tripLength, tripStatus } from '../../lib/trips';
import { formatMoney } from '../../lib/money';
import { longDate, shortDate, today } from '../../lib/dates';

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const hidden = useAmountsHidden();
  const [by, setBy] = useState<'category' | 'day'>('category');
  const { data, error, reload } = useFocusData(
    async (db) => {
      const [trip, txns, lk] = await Promise.all([getTrip(db, id), tripTransactions(db, id), loadLookups(db)]);
      return { trip, txns, lk };
    },
    [id],
  );

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load this trip." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Screen>
    );
  }
  const { trip, txns, lk } = data;
  if (!trip) return <Screen><Empty icon="airplane-outline" text="This trip was deleted." /></Screen>;

  const t = today();
  const status = tripStatus(trip, t);
  const sum = summariseTrip(trip, txns, t);
  const rows =
    by === 'category'
      ? sum.byCategory.map((c) => {
          const cat = c.key ? lk.category.get(c.key) : null;
          return { key: c.key ?? 'none', label: cat?.name ?? 'Uncategorised', color: cat?.color ?? colors.muted, rm: c.rm };
        })
      : [
          ...sum.byDay.map((d) => ({ key: d.date, label: shortDate(d.date), color: colors.primary, rm: d.rm })),
          // Picked in by hand but dated before or after the trip (a hotel booked ahead): one row, after the trip days.
          ...(sum.outside.count ? [{ key: 'outside', label: 'Other dates', color: colors.muted, rm: sum.outside.rm }] : []),
        ];
  const max = Math.max(1, ...rows.map((r) => r.rm));
  const money = (c: number) => (hidden ? MASK : formatMoney(c));

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: trip.name,
          headerRight: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Edit trip" hitSlop={8} onPress={() => router.push({ pathname: '/trip-edit', params: { id: trip.id } })} style={st.edit}>
              <Icon name="create-outline" size={22} color={colors.primary} />
            </Pressable>
          ),
        }}
      />
      <Card>
        <Muted>
          {longDate(trip.start_date)} – {longDate(trip.end_date)} · {status.label}
        </Muted>
        <View style={st.amounts}>
          <Money cents={sum.rm} fit style={st.rm} />
          {trip.currency !== 'MYR' && sum.foreign ? <Text style={st.foreign}>{hidden ? '••••' : formatForeign(sum.foreign, trip.currency)}</Text> : null}
        </View>
        <Text style={st.meta}>
          {money(sum.perDay)}/trip day ·{tripLength(trip)} days{trip.fx_rate && trip.currency !== 'MYR' ? ` · ${rateLabel(trip.currency, trip.fx_rate)}` : ''}
        </Text>
        {sum.budgetUsed !== null ? (
          <View style={{ marginTop: space.md }}>
            <ProgressBar value={sum.budgetUsed} color={sum.budgetUsed > 1 ? colors.danger : colors.primary} label="Trip budget used" />
            <Muted style={{ marginTop: 4 }}>
              {Math.round(sum.budgetUsed * 100)}% of {money(trip.budget!)} budget
              {sum.budgetUsed <= 1 ? ` · ${money(trip.budget! - sum.rm)} left` : ` · ${money(sum.rm - trip.budget!)} over`}
            </Muted>
          </View>
        ) : null}
      </Card>

      {txns.length ? (
        <>
          <Button
            title="Trip report"
            icon="bar-chart-outline"
            kind="secondary"
            onPress={() => router.push({ pathname: '/trip-report', params: { id: trip.id } })}
            style={{ marginBottom: space.md }}
          />
          <Segmented
            value={by}
            onChange={setBy}
            options={[
              { value: 'category', label: 'By category' },
              { value: 'day', label: 'By day' },
            ]}
          />
          <Card>
            {rows.map((r) => (
              <View key={r.key} style={st.bar} accessible accessibilityLabel={`${r.label}, ${money(r.rm)}`}>
                <View style={st.barHead}>
                  <Text style={st.barLabel} numberOfLines={1}>{r.label}</Text>
                  <Text style={st.barAmount}>{money(r.rm)}</Text>
                </View>
                <View style={st.track}>
                  <View style={[st.fill, { width: `${(r.rm / max) * 100}%`, backgroundColor: r.color }]} />
                </View>
              </View>
            ))}
          </Card>
          <Text style={st.section}>Records</Text>
          <Card style={{ paddingVertical: 0 }}>
            {txns.map((x) => (
              <TxnRow key={x.id} t={x} lk={lk} showDate />
            ))}
          </Card>
        </>
      ) : (
        <Empty icon="receipt-outline" text={status.phase === 'upcoming' ? 'Nothing yet. Spending you add during the trip shows up here.' : 'No spending recorded for this trip.'} />
      )}
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    edit: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    amounts: { flexDirection: 'row', alignItems: 'baseline', gap: space.md, marginTop: space.sm, flexWrap: 'wrap' },
    rm: { fontSize: 30, fontWeight: '800', color: colors.text },
    foreign: { fontSize: 17, color: colors.sub, fontVariant: ['tabular-nums'] },
    meta: { fontSize: 14, color: colors.sub, marginTop: 4 },
    bar: { marginBottom: space.md },
    barHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, marginBottom: 6 },
    barLabel: { flex: 1, fontSize: 14, color: colors.text, fontWeight: '600' },
    barAmount: { fontSize: 14, color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.segment, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4 },
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginLeft: space.xs },
  }),
);
