// One person: what's open between you, settle up, share a reminder image, edit name / phone.
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, Card, Empty, Label, Money, Muted, Screen } from '../../ui/components';
import { AmountField } from '../../ui/AmountKeypad';
import { DateField } from '../../ui/DateSheet';
import { AccountChips } from '../../ui/pickers';
import { ShareSheet, type ShareContent } from '../../ui/ShareCard';
import { loadLookups, useFocusData } from '../../ui/hooks';
import { toast } from '../../ui/toast';
import { colors, radius, space, themedSheet } from '../../ui/theme';
import { getPerson, listDebts, savePerson, settleUp } from '../../services/splits';
import { netFor } from '../../lib/split';
import { formatMoney, parseAmount } from '../../lib/money';
import { shortDate, today } from '../../lib/dates';
import * as repo from '../../db/repo';

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, db } = useFocusData(
    async (d) => {
      const [person, debts, lk, last] = await Promise.all([getPerson(d, id), listDebts(d, id), loadLookups(d), repo.getSetting(d, 'last_account')]);
      return { person, debts, lk, last };
    },
    [id],
  );
  const [settling, setSettling] = useState(false);
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [share, setShare] = useState<ShareContent | null>(null);

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load this person." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }
  const { person, debts, lk, last } = data;
  if (!person) return <Screen><Empty icon="person-outline" text="This person was removed." /></Screen>;

  const open = debts.filter((d) => d.status === 'open');
  const settled = debts.filter((d) => d.status === 'settled');
  const net = netFor(open.map((d) => ({ direction: d.direction, amount: d.amount, settled: d.settled_amount })));
  const accounts = lk.accounts.filter((a) => !a.archived);

  const startSettle = () => {
    setAmount((Math.abs(net) / 100).toFixed(2));
    setAccount(accounts.find((a) => a.id === last)?.id ?? accounts[0]?.id ?? null);
    setDate(today());
    setSettling(true);
  };
  const doSettle = async () => {
    const cents = parseAmount(amount);
    if (!cents) return Alert.alert('Amount', 'Enter an amount above RM 0.');
    if (cents > Math.abs(net)) return Alert.alert('Amount', `That's more than what's open (${formatMoney(Math.abs(net))}).`);
    if (!account) return Alert.alert('Account', 'Choose an account (add one in More → Accounts).');
    setBusy(true);
    try {
      const r = await settleUp(db, person.id, cents, account, date);
      setSettling(false);
      const left = Math.abs(net) - r.paid;
      toast(left ? `${formatMoney(r.paid)} settled · ${formatMoney(left)} still open` : `All settled with ${person.name}`);
      reload();
    } catch (e) {
      Alert.alert("Couldn't settle", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const saveEdit = async () => {
    try {
      await savePerson(db, { id: person.id, name, phone });
      setEditing(false);
      reload();
    } catch (e) {
      Alert.alert('Name', (e as Error).message);
    }
  };
  const openShare = () =>
    setShare({
      title: net > 0 ? `${person.name}, your share` : `What I owe ${person.name}`,
      headline: net > 0 ? `${person.name} owes ${formatMoney(net)}` : `I owe ${person.name} ${formatMoney(-net)}`,
      lines: open.map((d) => ({ name: d.title || 'Shared bill', sub: shortDate(d.date), amount: d.amount - d.settled_amount })),
      footer: net > 0 ? 'Please pay me back when you can. Thank you!' : undefined,
      payQr: net > 0,
    });

  return (
    <Screen>
      <Stack.Screen options={{ title: person.name }} />
      <Card>
        <Text style={st.label}>{net > 0 ? 'Owes you' : net < 0 ? 'You owe' : 'All settled'}</Text>
        {net !== 0 ? <Money cents={Math.abs(net)} fit style={[st.big, { color: net > 0 ? colors.income : colors.expense }]} /> : null}
        {person.phone ? <Muted>{person.phone}</Muted> : null}
        {net !== 0 ? (
          <View style={st.buttons}>
            <Button title="Settle up" icon="swap-horizontal" style={{ flex: 1 }} onPress={startSettle} />
            <Button title="Share" icon="share-social" kind="secondary" style={{ flex: 1 }} onPress={openShare} />
          </View>
        ) : null}
      </Card>

      {open.length ? (
        <>
          <Text style={st.section}>Open</Text>
          <Card style={{ paddingVertical: space.xs }}>
            {open.map((d) => (
              <DebtRow key={d.id} title={d.title} date={d.date} cents={d.amount - d.settled_amount} sub={d.settled_amount ? `${formatMoney(d.settled_amount)} of ${formatMoney(d.amount)} paid` : d.direction === 'i_owe' ? 'you owe' : 'owes you'} />
            ))}
          </Card>
        </>
      ) : null}
      {settled.length ? (
        <>
          <Text style={st.section}>Settled</Text>
          <Card style={{ paddingVertical: space.xs }}>
            {settled.map((d) => (
              <DebtRow key={d.id} title={d.title} date={d.date} cents={d.amount} sub="settled" muted />
            ))}
          </Card>
        </>
      ) : null}
      {!open.length && !settled.length ? <Empty icon="receipt-outline" text={`No splits with ${person.name} yet.`} /> : null}

      {editing ? (
        <Card>
          <Label>Name</Label>
          <TextInput value={name} onChangeText={setName} style={st.input} accessibilityLabel="Name" />
          <Label>Phone (optional)</Label>
          <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="For sending the share image" placeholderTextColor={colors.faint} style={st.input} accessibilityLabel="Phone" />
          <View style={st.buttons}>
            <Button title="Cancel" kind="ghost" style={{ flex: 1 }} onPress={() => setEditing(false)} />
            <Button title="Save" style={{ flex: 1 }} onPress={saveEdit} />
          </View>
        </Card>
      ) : (
        <Button
          title="Edit name or phone"
          icon="create-outline"
          kind="ghost"
          onPress={() => {
            setName(person.name);
            setPhone(person.phone ?? '');
            setEditing(true);
          }}
        />
      )}

      <Modal visible={settling} transparent animationType="slide" onRequestClose={() => setSettling(false)}>
        <View style={st.backdrop}>
          <View style={st.sheet}>
            <Text style={st.sheetTitle} accessibilityRole="header">
              {net > 0 ? `${person.name} paid you back` : `You paid ${person.name} back`}
            </Text>
            <Muted style={{ marginBottom: space.md }}>Oldest bills are settled first. A part payment leaves the rest open.</Muted>
            <AmountField label="Amount" value={amount} onChange={setAmount} big />
            <Label>{net > 0 ? 'Into account' : 'From account'}</Label>
            <AccountChips accounts={accounts} value={account} onChange={setAccount} />
            <DateField label="Date" value={date} onChange={setDate} />
            <View style={st.buttons}>
              <Button title="Cancel" kind="ghost" style={{ flex: 1 }} onPress={() => setSettling(false)} />
              <Button title="Settle" icon="checkmark" style={{ flex: 1 }} onPress={doSettle} loading={busy} />
            </View>
          </View>
        </View>
      </Modal>
      <ShareSheet content={share} onClose={() => setShare(null)} />
    </Screen>
  );
}

function DebtRow({ title, date, cents, sub, muted }: { title: string; date: string; cents: number; sub: string; muted?: boolean }) {
  return (
    <View style={st.debt}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[st.debtTitle, muted && { color: colors.sub }]} numberOfLines={1}>{title || 'Shared bill'}</Text>
        <Muted>{shortDate(date)} · {sub}</Muted>
      </View>
      <Money cents={cents} style={[st.debtAmount, muted && { color: colors.sub }]} />
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    label: { fontSize: 12, fontWeight: '600', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.4 },
    big: { fontSize: 32, fontWeight: '800', marginVertical: space.xs },
    buttons: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginTop: space.sm },
    debt: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm },
    debtTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
    debtAmount: { fontSize: 15, fontWeight: '700', color: colors.text },
    input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text, marginBottom: space.md },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.lg, paddingBottom: space.xl },
    sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.text, marginBottom: 4 },
  }),
);
