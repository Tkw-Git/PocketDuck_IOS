import React, { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { goBack } from '../ui/nav';
import * as repo from '../db/repo';
import { takeSnapshot } from '../services/networth';
import { normaliseDate, today } from '../lib/dates';
import { parseAmount } from '../lib/money';
import { Button, Muted, Screen } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { space } from '../ui/theme';

/** Manual value update for EPF / ASB / unit trust / FD / property. */
export default function AssetValue() {
  const { accountId } = useLocalSearchParams<{ accountId: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const [acc, setAcc] = useState<repo.Account | null>(null);
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today());

  useEffect(() => {
    repo.getAccount(db, accountId).then(setAcc);
  }, [db, accountId]);

  const save = async () => {
    const c = parseAmount(value);
    const d = normaliseDate(date);
    if (!c) return Alert.alert('Value', 'Enter the current value.');
    if (!d) return Alert.alert('Date', 'Use the format YYYY-MM-DD.');
    await repo.addBalanceEntry(db, accountId, c, d);
    await takeSnapshot(db);
    goBack(router);
  };

  return (
    <Screen footer={<Button title="Save" icon="checkmark" onPress={save} style={{ flex: 1 }} />}>
      <Stack.Screen options={{ title: acc ? `Update ${acc.name}` : 'Update value' }} />
      <AmountField label="Current value (RM)" value={value} onChange={setValue} autoOpen placeholder="e.g. from your KWSP app or ASB statement" />
      <DateField label="As of" value={date} onChange={setDate} />
      {acc?.interest_rate ? <Muted style={{ marginBottom: space.md }}>Interest of {acc.interest_rate}% p.a. is added automatically from this date.</Muted> : null}
    </Screen>
  );
}
