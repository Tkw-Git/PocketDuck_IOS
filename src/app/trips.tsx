// Trips: the one you're on now, upcoming and past ones.
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Empty, Icon, Money, Muted, ProgressBar, Screen } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { listTrips, tripTransactions } from '../services/trips';
import { formatForeign, summariseTrip, tripStatus } from '../lib/trips';
import { shortDate, today } from '../lib/dates';

export default function Trips() {
  const router = useRouter();
  const { data, error, reload } = useFocusData(async (db) => {
    const trips = await listTrips(db);
    const t = today();
    return Promise.all(trips.map(async (trip) => ({ trip, status: tripStatus(trip, t), sum: summariseTrip(trip, await tripTransactions(db, trip.id, trips), t) })));
  });

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load your trips." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }

  const groups = [
    { key: 'now', label: 'Now', list: data.filter((x) => x.status.phase === 'now') },
    { key: 'upcoming', label: 'Coming up', list: data.filter((x) => x.status.phase === 'upcoming').reverse() },
    { key: 'past', label: 'Past', list: data.filter((x) => x.status.phase === 'past') },
  ].filter((g) => g.list.length);

  return (
    <Screen>
      <Button title="New trip" icon="add" onPress={() => router.push('/trip-edit')} style={{ marginBottom: space.lg }} />
      {!data.length ? (
        <Empty icon="airplane-outline" text="No trips yet. Add one before you go: spending between the dates is grouped, and you can type amounts in the local currency." />
      ) : null}
      {groups.map((g) => (
        <View key={g.key} style={{ marginBottom: space.md }}>
          <Text style={st.section}>{g.label}</Text>
          {g.list.map(({ trip, status, sum }) => (
            <Pressable
              key={trip.id}
              accessibilityRole="button"
              accessibilityLabel={`${trip.name}, ${status.label}`}
              onPress={() => router.push({ pathname: '/trip/[id]', params: { id: trip.id } })}
              style={({ pressed }) => [st.card, status.phase === 'now' && st.cardNow, pressed && { opacity: 0.85 }]}
            >
              <View style={st.head}>
                <Icon name="airplane" size={18} color={colors.primary} />
                <Text style={st.name} numberOfLines={1}>{trip.name}</Text>
                <Icon name="chevron-forward" size={18} color={colors.sub} />
              </View>
              <Muted>
                {shortDate(trip.start_date)} – {shortDate(trip.end_date)} · {status.label}
              </Muted>
              <View style={st.amounts}>
                <Money cents={sum.rm} style={st.rm} />
                {trip.currency !== 'MYR' && sum.foreign ? <Text style={st.foreign}>{formatForeign(sum.foreign, trip.currency)}</Text> : null}
              </View>
              {sum.budgetUsed !== null ? (
                <>
                  <ProgressBar value={sum.budgetUsed} color={sum.budgetUsed > 1 ? colors.danger : colors.primary} label="Trip budget used" />
                  <Muted style={{ marginTop: 4, fontSize: 12 }}>{Math.round(sum.budgetUsed * 100)}% of the budget</Muted>
                </>
              ) : null}
            </Pressable>
          ))}
        </View>
      ))}
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginLeft: space.xs },
    card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
    cardNow: { borderColor: colors.primary, borderWidth: 1 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: 2 },
    name: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.text },
    amounts: { flexDirection: 'row', alignItems: 'baseline', gap: space.md, marginVertical: space.sm, flexWrap: 'wrap' },
    rm: { fontSize: 22, fontWeight: '800', color: colors.text },
    foreign: { fontSize: 15, color: colors.sub, fontVariant: ['tabular-nums'] },
  }),
);
