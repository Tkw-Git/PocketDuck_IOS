// More → Repeating: salary, rent, subscriptions. Monthly in/out, next date, pause, add by itself or ask first.
import React from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Empty, Icon, Money, Muted, Screen } from '../ui/components';
import { loadLookups, useFocusData } from '../ui/hooks';
import { MASK, useAmountsHidden } from '../ui/privacy';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { listRecurring, stopRecurring, updateRecurring, type Recurring } from '../services/recurring';
import { monthlyTotals, ruleLabel } from '../lib/recurring';
import { formatMoney } from '../lib/money';
import { shortDate } from '../lib/dates';

export default function RecurringScreen() {
  const router = useRouter();
  const hidden = useAmountsHidden();
  const { data, error, reload, db } = useFocusData(async (d) => {
    const [items, lk] = await Promise.all([listRecurring(d), loadLookups(d)]);
    return { items, lk };
  });

  if (!data) {
    return (
      <Screen>
        {error ? <Empty icon="alert-circle-outline" text="Couldn't load repeating records." action={<Button title="Try again" kind="secondary" onPress={reload} />} /> : <ActivityIndicator color={colors.primary} />}
      </Screen>
    );
  }
  const { items, lk } = data;
  const totals = monthlyTotals(items);

  const stop = (r: Recurring) =>
    Alert.alert('Stop repeating?', 'Records already added stay in Activity.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: async () => { await stopRecurring(db, r.id); reload(); } },
    ]);

  return (
    <Screen>
      <View style={st.totals}>
        <View style={st.total}>
          <Text style={st.totalLabel}>IN EACH MONTH</Text>
          <Money cents={totals.inflow} fit style={[st.totalAmt, { color: colors.income }]} />
        </View>
        <View style={st.total}>
          <Text style={st.totalLabel}>OUT EACH MONTH</Text>
          <Money cents={totals.outflow} fit style={[st.totalAmt, { color: colors.expense }]} />
        </View>
      </View>

      {!items.length ? (
        <Empty
          icon="repeat-outline"
          text="Nothing repeats yet. Add your salary (or rent) once, tap the repeat chip on the Add screen, and it's added for you every month."
          action={<Button title="Add salary" icon="add" onPress={() => router.push({ pathname: '/txn/[id]', params: { id: 'new', type: 'income', categoryId: 'salary' } })} />}
        />
      ) : null}

      {items.map((r) => {
        const cat = r.category_id ? lk.category.get(r.category_id) : null;
        const acc = lk.account.get(r.account_id);
        return (
          <Card key={r.id} style={r.paused ? { opacity: 0.7 } : undefined}>
            <View style={st.head}>
              <View style={[st.icon, { backgroundColor: (cat?.color ?? colors.primary) + '22' }]}>
                <Icon name={cat?.icon ?? (r.type === 'income' ? 'cash-outline' : 'receipt-outline')} size={18} color={cat?.color ?? colors.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.name} numberOfLines={1}>{r.merchant || cat?.name || (r.type === 'income' ? 'Income' : 'Bill')}</Text>
                <Muted>{ruleLabel(r.day)} · {acc?.name ?? 'Account'}</Muted>
              </View>
              <Text style={[st.amount, { color: r.type === 'income' ? colors.income : colors.expense }]}>
                {hidden ? MASK : `${r.type === 'income' ? '+' : '−'}${formatMoney(r.amount)}`}
              </Text>
            </View>
            <Muted style={{ marginTop: space.sm }}>{r.paused ? 'Paused' : `Next: ${shortDate(r.next_date)}${r.auto ? '' : ' · you check it first'}`}</Muted>
            <View style={st.row}>
              <Text style={st.rowText}>Add by itself</Text>
              <Switch value={!!r.auto} onValueChange={async (v) => { await updateRecurring(db, r.id, { auto: v ? 1 : 0 }); reload(); }} accessibilityLabel={`${r.merchant || 'Record'}: add by itself`} trackColor={{ true: colors.primary, false: colors.line }} />
            </View>
            <Muted style={{ fontSize: 12 }}>{r.auto ? 'Added on the day, with Undo.' : 'Waits in the Review queue so you can change the amount (e.g. salary with OT).'}</Muted>
            <View style={st.buttons}>
              <Button title={r.paused ? 'Resume' : 'Pause'} icon={r.paused ? 'play' : 'pause'} kind="secondary" style={{ flex: 1 }} onPress={async () => { await updateRecurring(db, r.id, { paused: r.paused ? 0 : 1 }); reload(); }} />
              <Button title="Stop" icon="close" kind="ghost" style={{ flex: 1 }} onPress={() => stop(r)} />
            </View>
          </Card>
        );
      })}
      {items.length ? <Muted style={{ fontSize: 12 }}>To change the amount, edit next month’s record or stop and add it again.</Muted> : null}
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    totals: { flexDirection: 'row', gap: space.md, marginBottom: space.md },
    total: { flex: 1, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
    totalLabel: { fontSize: 11, fontWeight: '700', color: colors.sub, letterSpacing: 0.4, marginBottom: 6 },
    totalAmt: { fontSize: 20, fontWeight: '800' },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    icon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    name: { fontSize: 16, fontWeight: '700', color: colors.text },
    amount: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginTop: space.sm },
    rowText: { fontSize: 15, fontWeight: '600', color: colors.text },
    buttons: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  }),
);
