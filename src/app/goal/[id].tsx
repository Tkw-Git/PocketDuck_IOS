// One goal: progress, monthly amount to stay on track, add / take out money (set-aside goals), mark done.
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Empty, Icon, Label, Money, Muted, ProgressBar, Screen, Segmented } from '../../ui/components';
import { AmountField } from '../../ui/AmountKeypad';
import { DateField } from '../../ui/DateSheet';
import { useFocusData } from '../../ui/hooks';
import { useKeyboardHeight } from '../../ui/keyboard';
import { MASK, useAmountsHidden } from '../../ui/privacy';
import { toast } from '../../ui/toast';
import { colors, radius, space, themedSheet } from '../../ui/theme';
import { addEntry, deleteEntry, getGoal, listEntries, setGoalStatus } from '../../services/goals';
import { goalLine } from '../../ui/goalText';
import { formatMoney, parseAmount } from '../../lib/money';
import { longDate, shortDate, today } from '../../lib/dates';

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const hidden = useAmountsHidden();
  const { data, error, reload, db } = useFocusData(
    async (d) => {
      const [goal, entries] = await Promise.all([getGoal(d, id), listEntries(d, id)]);
      return { goal, entries };
    },
    [id],
  );
  const [sheet, setSheet] = useState(false);
  const [dir, setDir] = useState<'in' | 'out'>('in');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const kb = useKeyboardHeight();

  if (!data) {
    return (
      <Screen>
        {error ? <Empty icon="alert-circle-outline" text="Couldn't load this goal." action={<Button title="Try again" kind="secondary" onPress={reload} />} /> : <ActivityIndicator color={colors.primary} />}
      </Screen>
    );
  }
  const { goal, entries } = data;
  if (!goal) return <Screen><Empty icon="flag-outline" text="This goal was deleted." /></Screen>;
  const p = goal.progress;
  const m = (c: number) => (hidden ? MASK : formatMoney(c));

  const save = async () => {
    const cents = parseAmount(amount);
    if (!cents) return Alert.alert('Amount', 'Enter an amount above RM 0.');
    setBusy(true);
    try {
      await addEntry(db, goal.id, dir === 'in' ? cents : -cents, date, note.trim() || null);
      setSheet(false);
      const after = p.saved + (dir === 'in' ? cents : -cents);
      toast(after >= goal.target ? `Goal reached — ${formatMoney(after)} saved.` : `${dir === 'in' ? 'Added' : 'Took out'} ${formatMoney(cents)}`);
      reload();
    } catch (e) {
      Alert.alert('Goal', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const removeEntry = (entryId: string) =>
    Alert.alert('Remove this entry?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => { await deleteEntry(db, entryId); reload(); } },
    ]);

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: goal.name,
          headerRight: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Edit goal" hitSlop={8} onPress={() => router.push({ pathname: '/goal-edit', params: { id: goal.id } })} style={st.edit}>
              <Icon name="create-outline" size={22} color={colors.primary} />
            </Pressable>
          ),
        }}
      />
      <Card>
        <View style={st.amounts}>
          <Money cents={p.saved} fit style={st.saved} />
          <Text style={st.of}>of {m(goal.target)}</Text>
        </View>
        <ProgressBar value={p.pct} color={p.reached ? colors.income : colors.primary} label={`${goal.name} progress`} />
        <Text style={st.line}>{goalLine(goal, hidden)}</Text>
        <Muted>
          {goal.target_date ? `Target ${longDate(goal.target_date)}` : 'No target date'}
          {goal.accountName ? ` · follows ${goal.accountName}` : ''}
        </Muted>
        <View style={st.buttons}>
          {!goal.account_id ? <Button title="Add money" icon="add" style={{ flex: 1 }} onPress={() => { setDir('in'); setAmount(''); setDate(today()); setNote(''); setSheet(true); }} /> : null}
          {goal.status === 'active' ? (
            <Button title="Mark as done" icon="checkmark" kind="secondary" style={{ flex: 1 }} onPress={async () => { await setGoalStatus(db, goal.id, 'done'); toast(`${goal.name} marked as done`); reload(); }} />
          ) : (
            <Button title="Reopen" icon="refresh" kind="secondary" style={{ flex: 1 }} onPress={async () => { await setGoalStatus(db, goal.id, 'active'); reload(); }} />
          )}
        </View>
      </Card>

      {!goal.account_id ? (
        entries.length ? (
          <>
            <Text style={st.section}>History</Text>
            <Card style={{ paddingVertical: space.xs }}>
              {entries.map((e) => (
                <Pressable key={e.id} accessibilityRole="button" accessibilityHint="Long-press to remove" onLongPress={() => removeEntry(e.id)} style={st.entry}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={st.entryTitle} numberOfLines={1}>{e.note || (e.amount > 0 ? 'Set aside' : 'Taken out')}</Text>
                    <Muted>{shortDate(e.date)}</Muted>
                  </View>
                  <Text style={[st.entryAmount, { color: e.amount > 0 ? colors.income : colors.expense }]}>
                    {hidden ? MASK : `${e.amount > 0 ? '+' : '−'}${formatMoney(Math.abs(e.amount))}`}
                  </Text>
                </Pressable>
              ))}
            </Card>
            <Muted style={{ fontSize: 12 }}>Long-press an entry to remove it.</Muted>
          </>
        ) : (
          <Empty icon="wallet-outline" text="Nothing set aside yet. Tap Add money each time you put some away." />
        )
      ) : null}

      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <View style={st.backdrop}>
          <View style={[st.sheet, kb ? { paddingBottom: space.xl + kb } : null]}>
            <Segmented
              value={dir}
              onChange={setDir}
              options={[
                { value: 'in', label: 'Set aside' },
                { value: 'out', label: 'Take out' },
              ]}
            />
            <AmountField label="Amount" value={amount} onChange={setAmount} big />
            <DateField label="Date" value={date} onChange={setDate} />
            <Label>Note (optional)</Label>
            <TextInput value={note} onChangeText={setNote} placeholder="e.g. Bonus" placeholderTextColor={colors.faint} style={st.input} accessibilityLabel="Note" />
            <View style={st.buttons}>
              <Button title="Cancel" kind="ghost" style={{ flex: 1 }} onPress={() => setSheet(false)} />
              <Button title="Save" icon="checkmark" style={{ flex: 1 }} onPress={save} loading={busy} />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    edit: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    amounts: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, marginBottom: space.md, flexWrap: 'wrap' },
    saved: { fontSize: 30, fontWeight: '800', color: colors.text },
    of: { fontSize: 16, color: colors.sub, fontVariant: ['tabular-nums'] },
    line: { fontSize: 15, color: colors.text, fontWeight: '600', marginTop: space.md, marginBottom: 4 },
    buttons: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginLeft: space.xs },
    entry: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm },
    entryTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
    entryAmount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
    input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text, marginBottom: space.md },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.lg, paddingBottom: space.xl },
  }),
);
