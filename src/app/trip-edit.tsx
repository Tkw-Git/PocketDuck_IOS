// New / edit trip: name, dates, currency + rate, optional RM budget.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Button, Card, Label, Muted, Screen } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { goBack } from '../ui/nav';
import { toast } from '../ui/toast';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { deleteTrip, getTrip, liveRate, saveTrip } from '../services/trips';
import { TRIP_CURRENCIES, rateLabel } from '../lib/trips';
import { addDays, today } from '../lib/dates';
import { parseAmount } from '../lib/money';

export default function TripEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const [loaded, setLoaded] = useState(!id);
  const [name, setName] = useState('');
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState(addDays(today(), 6));
  const [currency, setCurrency] = useState('JPY');
  const [rate, setRate] = useState<{ code: string; value: number | null } | null>(null);
  const [ownRate, setOwnRate] = useState('');
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    getTrip(db, id).then((t) => {
      if (t) {
        setName(t.name);
        setStart(t.start_date);
        setEnd(t.end_date);
        setCurrency(t.currency);
        setOwnRate(t.fx_rate ? String(t.fx_rate) : '');
        setBudget(t.budget ? (t.budget / 100).toFixed(2) : '');
      }
      setLoaded(true);
    });
  }, [db, id]);

  useEffect(() => {
    let alive = true;
    liveRate(db, currency).then((r) => alive && setRate({ code: currency, value: r }));
    return () => {
      alive = false;
    };
  }, [db, currency]);

  if (!loaded) {
    return (
      <Screen>
        <ActivityIndicator color={colors.primary} />
      </Screen>
    );
  }

  // undefined while today's rate for the chosen currency is still loading
  const market = rate && rate.code === currency ? rate.value : undefined;
  const own = ownRate ? Number(ownRate) : null;
  const save = async () => {
    if (own !== null && !(own > 0)) return Alert.alert('Rate', 'Enter a rate above 0, or leave it empty to use today’s rate.');
    if (currency !== 'MYR' && own === null && !market) return Alert.alert('Rate', 'No exchange rate right now (offline?). Type the rate from your money changer.');
    setBusy(true);
    try {
      const tid = await saveTrip(db, {
        id,
        name,
        start_date: start,
        end_date: end,
        currency,
        // Keep the rate fixed for the trip: your own, else today's market rate.
        fx_rate: currency === 'MYR' ? 1 : own ?? market ?? null,
        budget: budget ? parseAmount(budget) : null,
      });
      toast(id ? 'Trip saved' : `${name.trim()} added`);
      if (id) goBack(router);
      else router.replace({ pathname: '/trip/[id]', params: { id: tid } });
    } catch (e) {
      Alert.alert('Trip', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert('Delete trip?', 'Its records stay in Activity; only the trip grouping is removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteTrip(db, id!);
          router.replace('/trips');
        },
      },
    ]);

  return (
    <Screen
      footer={
        <>
          {id ? <Button title="Delete" icon="trash-outline" kind="danger" onPress={remove} /> : null}
          <Button title={id ? 'Save trip' : 'Add trip'} icon="checkmark" onPress={save} loading={busy} style={{ flex: 1 }} />
        </>
      }
    >
      <Stack.Screen options={{ title: id ? 'Edit trip' : 'New trip' }} />
      <Card>
        <Label>Trip name</Label>
        <TextInput value={name} onChangeText={setName} placeholder="e.g. Japan 2026" placeholderTextColor={colors.faint} style={st.input} accessibilityLabel="Trip name" />
        <DateField label="From" value={start} onChange={(d) => { setStart(d); if (d > end) setEnd(d); }} />
        <DateField label="To" value={end} onChange={setEnd} />
      </Card>

      <Card>
        <Label>Currency</Label>
        <View style={st.wrap}>
          {TRIP_CURRENCIES.map((c) => (
            <Pressable
              key={c.code}
              accessibilityRole="radio"
              accessibilityState={{ selected: currency === c.code }}
              accessibilityLabel={c.name}
              onPress={() => setCurrency(c.code)}
              style={[st.cur, currency === c.code && st.curOn]}
            >
              <Text style={[st.curText, currency === c.code && { color: '#fff' }]}>{c.code}</Text>
            </Pressable>
          ))}
        </View>
        {currency !== 'MYR' ? (
          <>
            <Text style={st.rate} accessibilityLiveRegion="polite">
              {market === undefined ? 'Getting today’s rate…' : market ? `Today: ${rateLabel(currency, market)}` : 'No rate right now (offline). Type your own below.'}
            </Text>
            <AmountField label="Your own rate (optional)" value={ownRate} onChange={setOwnRate} prefix={`RM per 1 ${currency}`} decimals={4} />
            <Muted style={{ fontSize: 12 }}>
              {own ? `Using ${rateLabel(currency, own)} for the whole trip.` : 'Leave empty to keep today’s rate for the whole trip. Card charges can be corrected later on each record.'}
            </Muted>
          </>
        ) : null}
      </Card>

      <Card>
        <AmountField label="Budget in RM (optional)" value={budget} onChange={setBudget} />
        <Muted style={{ fontSize: 12 }}>Records between the dates are added to the trip, including ones already saved.</Muted>
      </Card>

    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text, marginBottom: space.md },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
    cur: { minWidth: 64, minHeight: 48, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
    curOn: { backgroundColor: colors.primary, borderColor: colors.primary },
    curText: { fontSize: 14, fontWeight: '700', color: colors.text },
    rate: { fontSize: 15, color: colors.text, fontWeight: '600', marginBottom: space.md },
  }),
);
