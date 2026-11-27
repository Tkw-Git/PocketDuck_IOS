// Split & debts: who owes you, who you owe, per person.
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Empty, Icon, Money, Muted, Screen, Segmented } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { peopleSummary } from '../services/splits';
import { shortDate } from '../lib/dates';

export default function People() {
  const router = useRouter();
  const [tab, setTab] = useState<'open' | 'settled'>('open');
  const { data, error, reload } = useFocusData((db) => peopleSummary(db));

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load your splits." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }

  const rows = data.people.filter((p) => (tab === 'open' ? p.net !== 0 : p.net === 0 && p.last));
  return (
    <Screen>
      <View style={st.totals}>
        <Total label="Owed to you" cents={data.owedToMe} color={colors.income} />
        <Total label="You owe" cents={data.iOwe} color={data.iOwe ? colors.expense : colors.text} />
      </View>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'settled', label: 'Settled' },
        ]}
      />

      {rows.length ? (
        <Card style={{ paddingVertical: 0, paddingHorizontal: space.md }}>
          {rows.map((p, i) => (
            <Pressable
              key={p.person.id}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/person/[id]', params: { id: p.person.id } })}
              style={({ pressed }) => [st.row, i < rows.length - 1 && st.rowLine, pressed && { backgroundColor: colors.pressed }]}
            >
              <View style={st.avatar}>
                <Text style={st.avatarText}>{p.person.name.slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.name} numberOfLines={1}>{p.person.name}</Text>
                <Muted>
                  {p.net > 0 ? 'owes you' : p.net < 0 ? 'you owe' : 'all settled'}
                  {p.last ? ` · last ${shortDate(p.last)}` : ''}
                </Muted>
              </View>
              {p.net !== 0 ? <Money cents={Math.abs(p.net)} style={[st.amount, { color: p.net > 0 ? colors.income : colors.expense }]} /> : null}
              <Icon name="chevron-forward" size={18} color={colors.sub} />
            </Pressable>
          ))}
        </Card>
      ) : (
        <Empty
          icon="people-outline"
          text={tab === 'open' ? 'Nobody owes anything. To split a bill, open it in Activity and tap Split this bill.' : 'No settled splits yet.'}
        />
      )}
    </Screen>
  );
}

function Total({ label, cents, color }: { label: string; cents: number; color: string }) {
  return (
    <View style={st.total}>
      <Text style={st.totalLabel}>{label}</Text>
      <Money cents={cents} fit style={[st.totalAmount, { color }]} />
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    totals: { flexDirection: 'row', gap: space.md, marginBottom: space.md },
    total: { flex: 1, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
    totalLabel: { fontSize: 12, fontWeight: '600', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 },
    totalAmount: { fontSize: 22, fontWeight: '800' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingVertical: space.sm },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: colors.primary, fontWeight: '700', fontSize: 16 },
    name: { fontSize: 15, fontWeight: '600', color: colors.text },
    amount: { fontSize: 15, fontWeight: '700' },
  }),
);
