// New / edit savings goal: name, target, optional date, and what it tracks (an account, or money set aside).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Button, Card, Label, Muted, Screen, Segmented } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { AccountChips } from '../ui/pickers';
import { loadLookups, type Lookups } from '../ui/hooks';
import { goBack } from '../ui/nav';
import { toast } from '../ui/toast';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { deleteGoal, getGoal, saveGoal } from '../services/goals';
import { parseAmount } from '../lib/money';

export default function GoalEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const [lk, setLk] = useState<Lookups | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [date, setDate] = useState('');
  const [tracks, setTracks] = useState<'manual' | 'account'>('manual');
  const [account, setAccount] = useState<string | null>(null);
  const [status, setStatus] = useState<'active' | 'done'>('active');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      setLk(await loadLookups(db));
      if (!id) return;
      const g = await getGoal(db, id);
      if (!g) return;
      setName(g.name);
      setTarget((g.target / 100).toFixed(2));
      setDate(g.target_date ?? '');
      setTracks(g.account_id ? 'account' : 'manual');
      setAccount(g.account_id);
      setStatus(g.status);
    })();
  }, [db, id]);

  if (!lk) {
    return (
      <Screen>
        <ActivityIndicator color={colors.primary} />
      </Screen>
    );
  }

  const save = async () => {
    if (tracks === 'account' && !account) return Alert.alert('Account', 'Pick the account this goal follows.');
    setBusy(true);
    try {
      const gid = await saveGoal(db, { id, name, target: parseAmount(target) ?? 0, target_date: date || null, account_id: tracks === 'account' ? account : null, status });
      toast(id ? 'Goal saved' : `${name.trim()} added`);
      if (id) goBack(router);
      else router.replace({ pathname: '/goal/[id]', params: { id: gid } });
    } catch (e) {
      Alert.alert('Goal', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert('Delete goal?', 'Money you marked as set aside for it is removed too. Your accounts don’t change.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteGoal(db, id!);
          router.replace('/goals');
        },
      },
    ]);

  return (
    <Screen
      footer={
        <>
          {id ? <Button title="Delete" icon="trash-outline" kind="danger" onPress={remove} /> : null}
          <Button title={id ? 'Save goal' : 'Add goal'} icon="checkmark" onPress={save} loading={busy} style={{ flex: 1 }} />
        </>
      }
    >
      <Stack.Screen options={{ title: id ? 'Edit goal' : 'New goal' }} />
      <Card>
        <Label>Goal</Label>
        <TextInput value={name} onChangeText={setName} placeholder="e.g. Emergency fund" placeholderTextColor={colors.faint} style={st.input} accessibilityLabel="Goal name" />
        <AmountField label="Target (RM)" value={target} onChange={setTarget} big />
        <DateField label="By (optional)" value={date} onChange={setDate} optional placeholder="No date" />
      </Card>
      <Card>
        <Label>How it’s counted</Label>
        <Segmented
          value={tracks}
          onChange={setTracks}
          options={[
            { value: 'manual', label: 'Money I set aside' },
            { value: 'account', label: 'An account' },
          ]}
        />
        {tracks === 'account' ? (
          <View>
            <AccountChips accounts={lk.accounts} value={account} onChange={setAccount} />
            <Muted style={{ fontSize: 12 }}>Progress follows this account’s balance, e.g. your ASB or a savings account.</Muted>
          </View>
        ) : (
          <Muted style={{ fontSize: 12 }}>Add amounts on the goal as you put money aside. It’s a tracker: your accounts don’t change.</Muted>
        )}
      </Card>
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text, marginBottom: space.md },
  }),
);
