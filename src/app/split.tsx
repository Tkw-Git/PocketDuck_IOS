// Split bill: share a saved expense with friends — equally, by item, or by amount.
// Only my share stays as spending; the rest becomes "owed to you" (or "you owe" when a friend paid).
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import type { Txn } from '../db/repo';
import { Button, Card, Empty, Icon, Label, Money, Muted, Screen, Segmented } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { ShareSheet, type ShareContent } from '../ui/ShareCard';
import { loadLookups, type Lookups } from '../ui/hooks';
import { goBack } from '../ui/nav';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { listPeople, savePerson, saveSplit, splitShareLines, type Person } from '../services/splits';
import { computeSplit, ME, recordsFor, type SplitItem, type SplitMode, type Who } from '../lib/split';
import { formatMoney, parseAmount } from '../lib/money';
import { longDate } from '../lib/dates';

export default function SplitBill() {
  const { txn: txnId } = useLocalSearchParams<{ txn: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const [txn, setTxn] = useState<Txn | null | undefined>(undefined);
  const [lk, setLk] = useState<Lookups | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [chosen, setChosen] = useState<Who[]>([ME]);
  const [payer, setPayer] = useState<Who>(ME);
  const [mode, setMode] = useState<SplitMode>('equal');
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<SplitItem[]>([]);
  const [fromReceipt, setFromReceipt] = useState(false);
  const [assign, setAssign] = useState<Record<string, Who[]>>({});
  const [amounts, setAmounts] = useState<Record<Who, string>>({});
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemAmount, setItemAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ splitId: string; message: string } | null>(null);
  const [share, setShare] = useState<ShareContent | null>(null);

  useEffect(() => {
    (async () => {
      const t = txnId ? await repo.getTransaction(db, txnId) : null;
      const [lookups, ppl] = await Promise.all([loadLookups(db), listPeople(db)]);
      setLk(lookups);
      setPeople(ppl);
      setTxn(t ?? null);
      if (!t) return;
      setTitle(t.merchant);
      if (t.receipt_id) {
        const its = await repo.receiptItems(db, t.receipt_id);
        if (its.length) {
          setItems(its.map((i) => ({ id: i.id, name: i.qty > 1 ? `${i.name} ×${i.qty}` : i.name, amount: i.amount })));
          setFromReceipt(true);
        }
      }
    })().catch(() => setTxn(null));
  }, [db, txnId]);

  const names = useMemo(() => Object.fromEntries([[ME, 'Me'], ...people.map((p) => [p.id, p.name])]) as Record<Who, string>, [people]);
  const total = txn?.amount ?? 0;
  const result = useMemo(
    () =>
      computeSplit({
        total,
        mode,
        people: chosen,
        payer,
        items,
        assign,
        amounts: Object.fromEntries(Object.entries(amounts).map(([w, v]) => [w, parseAmount(v) ?? 0])),
      }),
    [total, mode, chosen, payer, items, assign, amounts],
  );

  if (txn === undefined || !lk) {
    return (
      <Screen>
        <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </Screen>
    );
  }
  if (!txn || txn.type !== 'expense') return <Screen><Empty icon="people-outline" text="Only a saved expense can be split. Open the bill in Activity and tap Split this bill." /></Screen>;
  if (txn.split_id) return <Screen><Empty icon="people-outline" text="This bill is already split. See More → Split & debts." /></Screen>;

  const toggle = (w: Who) => {
    if (w === payer && chosen.includes(w) && w !== ME) setPayer(ME);
    setChosen((c) => (c.includes(w) ? c.filter((x) => x !== w) : [...c, w]));
  };
  const pickPayer = (w: Who) => {
    setPayer(w);
    if (!chosen.includes(w)) setChosen((c) => [...c, w]);
  };
  const addPerson = async () => {
    try {
      const id = await savePerson(db, { name: newName });
      const p = { id, name: newName.trim(), phone: null, aliases: [] };
      setPeople((ps) => [p, ...ps]);
      setChosen((c) => [...c, id]);
      setNewName('');
      setAdding(false);
    } catch (e) {
      Alert.alert('Name', (e as Error).message);
    }
  };
  const addItem = () => {
    const cents = parseAmount(itemAmount);
    if (!itemName.trim() || !cents) return Alert.alert('Item', 'Enter the item name and its price.');
    setItems((its) => [...its, { id: `m${Date.now()}`, name: itemName.trim(), amount: cents }]);
    setItemName('');
    setItemAmount('');
  };
  const toggleItem = (id: string, w: Who) =>
    setAssign((a) => {
      const cur = a[id] ?? [];
      return { ...a, [id]: cur.includes(w) ? cur.filter((x) => x !== w) : [...cur, w] };
    });

  const mine = result.shares[ME] ?? 0;
  const iHadNothing = payer !== ME && mine === 0;
  const error = result.error ?? (iHadNothing ? 'You had nothing from this bill, so there is nothing to record. Tick Me or change who paid.' : null);

  const save = async () => {
    if (error) return;
    setSaving(true);
    try {
      const itemsByPerson: Record<Who, string[]> = {};
      if (mode === 'item') for (const it of items) for (const w of assign[it.id] ?? []) (itemsByPerson[w] ??= []).push(it.name);
      const splitId = await saveSplit(db, { txn, title, mode, payer, shares: result.shares, itemsByPerson, names });
      const rec = recordsFor(total, result.shares, payer);
      const cat = txn.category_id ? lk.category.get(txn.category_id)?.name : null;
      const owed = rec.debts.filter((d) => d.direction === 'owed_to_me');
      const message =
        payer === ME
          ? `${listNames(owed.map((d) => names[d.person]))} ${owed.length > 1 ? 'owe' : 'owes'} you ${formatMoney(rec.lend)}.${mine ? ` Your share ${formatMoney(mine)} stays in ${cat ?? 'spending'}.` : ''}`
          : `You owe ${names[payer]} ${formatMoney(mine)}. Your share is in ${cat ?? 'spending'}; your account changes when you pay ${names[payer]} back.`;
      setSaved({ splitId, message });
    } catch (e) {
      Alert.alert("Couldn't save the split", (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const openShare = async () => {
    if (!saved) return;
    const d = await splitShareLines(db, saved.splitId);
    if (!d) return;
    setShare({
      title: d.title,
      date: d.date,
      headline: `Total ${formatMoney(d.total)} · paid by ${d.paidBy === 'Me' ? 'me' : d.paidBy}`,
      lines: d.lines,
      footer: d.paidBy === 'Me' ? 'Please pay me back your share. Thank you!' : undefined,
      payQr: d.paidBy === 'Me',
    });
  };

  if (saved) {
    return (
      <Screen>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
            <Icon name="checkmark-circle" size={22} color={colors.income} />
            <Text style={st.h1} accessibilityRole="header">Split saved</Text>
          </View>
          <Text style={st.body}>{saved.message}</Text>
        </Card>
        <Button title="Share image" icon="share-social" onPress={openShare} style={{ marginBottom: space.sm }} />
        <Button title="Open Split & debts" icon="people" kind="secondary" onPress={() => router.replace('/people')} style={{ marginBottom: space.sm }} />
        <Button title="Done" kind="ghost" onPress={() => goBack(router)} />
        <ShareSheet content={share} onClose={() => setShare(null)} />
      </Screen>
    );
  }

  const others = people.filter((p) => !chosen.includes(p.id));
  return (
    <Screen>
      <Card>
        <Label>Bill</Label>
        <TextInput value={title} onChangeText={setTitle} placeholder="What was it? e.g. Dinner at Chagee" placeholderTextColor={colors.faint} style={st.input} accessibilityLabel="Bill name" />
        <View style={st.totalRow}>
          <Money cents={total} style={st.total} />
          <Muted>{longDate(txn.date)}</Muted>
        </View>
      </Card>

      <Card>
        <Label>Who was there</Label>
        <View style={st.wrap}>
          {chosen.map((w) => (
            <Toggle key={w} label={names[w] ?? 'Someone'} on onPress={() => toggle(w)} />
          ))}
          {!chosen.includes(ME) ? <Toggle label="Me" on={false} onPress={() => toggle(ME)} /> : null}
          {others.slice(0, 8).map((p) => (
            <Toggle key={p.id} label={p.name} on={false} onPress={() => toggle(p.id)} />
          ))}
          <Pressable accessibilityRole="button" onPress={() => setAdding(true)} style={[st.toggle, st.addToggle]}>
            <Icon name="add" size={16} color={colors.primary} />
            <Text style={[st.toggleText, { color: colors.primary }]}>Add person</Text>
          </Pressable>
        </View>
        {adding ? (
          <View style={st.addRow}>
            <TextInput autoFocus value={newName} onChangeText={setNewName} onSubmitEditing={addPerson} placeholder="Name, e.g. Ali" placeholderTextColor={colors.faint} style={[st.input, { flex: 1, marginBottom: 0 }]} accessibilityLabel="New person's name" />
            <Button title="Add" onPress={addPerson} />
          </View>
        ) : null}

        <Label>Who paid</Label>
        <View style={st.wrap}>
          {chosen.map((w) => (
            <Toggle key={w} label={names[w] ?? 'Someone'} on={payer === w} onPress={() => pickPayer(w)} radio />
          ))}
        </View>
      </Card>

      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'equal', label: 'Equal' },
          { value: 'item', label: 'By item' },
          { value: 'amount', label: 'By amount' },
        ]}
      />

      {mode === 'item' ? (
        <Card>
          {fromReceipt ? <Muted style={{ marginBottom: space.sm }}>Tap names under each item. Shared items are split equally; service charge and SST follow each person&apos;s items.</Muted> : (
            <Muted style={{ marginBottom: space.sm }}>Add the items, then tap who had each one. (✨ Scan with AI fills these in for you.)</Muted>
          )}
          {items.map((it) => (
            <View key={it.id} style={st.item}>
              <View style={st.itemHead}>
                <Text style={st.itemName} numberOfLines={2}>{it.name}</Text>
                <Money cents={it.amount} style={st.itemAmount} />
              </View>
              <View style={st.wrap}>
                {chosen.map((w) => (
                  <Toggle key={w} small label={names[w] ?? 'Someone'} on={(assign[it.id] ?? []).includes(w)} onPress={() => toggleItem(it.id, w)} />
                ))}
              </View>
            </View>
          ))}
          {!fromReceipt ? (
            <View style={{ marginTop: space.sm }}>
              <TextInput value={itemName} onChangeText={setItemName} placeholder="Item, e.g. Mee goreng" placeholderTextColor={colors.faint} style={st.input} accessibilityLabel="Item name" />
              <AmountField label="Price" value={itemAmount} onChange={setItemAmount} />
              <Button title="Add item" icon="add" kind="secondary" onPress={addItem} />
            </View>
          ) : null}
        </Card>
      ) : null}

      {mode === 'amount' ? (
        <Card>
          {chosen.map((w) => (
            <AmountField key={w} label={names[w] ?? 'Someone'} value={amounts[w] ?? ''} onChange={(v) => setAmounts((a) => ({ ...a, [w]: v }))} />
          ))}
        </Card>
      ) : null}

      <Card>
        <Label>Shares</Label>
        {chosen.map((w) => (
          <View key={w} style={st.shareRow}>
            <Text style={st.shareName}>{names[w] ?? 'Someone'}{w === payer ? ' · paid' : ''}</Text>
            <Money cents={result.shares[w] ?? 0} style={st.shareAmount} />
          </View>
        ))}
        {result.unassigned !== 0 ? (
          <View style={st.shareRow}>
            <Text style={[st.shareName, { color: colors.warnText }]}>{result.unassigned > 0 ? 'Not given to anyone' : 'Over the bill by'}</Text>
            <Money cents={Math.abs(result.unassigned)} style={[st.shareAmount, { color: colors.warnText }]} />
          </View>
        ) : null}
        {error ? <Text style={st.error} accessibilityLiveRegion="polite">{error}</Text> : null}
        {payer === ME && !error ? (
          <Muted style={{ marginTop: space.sm }}>Paid from {lk.account.get(txn.account_id)?.name ?? 'your account'}. Only your share counts as spending.</Muted>
        ) : null}
      </Card>

      <Button title="Save split" icon="checkmark" onPress={save} disabled={!!error} loading={saving} />
    </Screen>
  );
}

const listNames = (n: string[]) => (n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);

function Toggle({ label, on, onPress, small, radio }: { label: string; on: boolean; onPress: () => void; small?: boolean; radio?: boolean }) {
  return (
    <Pressable
      accessibilityRole={radio ? 'radio' : 'checkbox'}
      accessibilityState={radio ? { selected: on } : { checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={small ? 4 : 0}
      style={({ pressed }) => [st.toggle, small && st.toggleSmall, on && st.toggleOn, pressed && { opacity: 0.7 }]}
    >
      {on ? <Icon name="checkmark" size={14} color="#fff" /> : null}
      <Text style={[st.toggleText, on && { color: '#fff' }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    h1: { fontSize: 18, fontWeight: '700', color: colors.text },
    body: { fontSize: 15, color: colors.text, lineHeight: 21 },
    input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text, marginBottom: space.md },
    totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' },
    total: { fontSize: 28, fontWeight: '800', color: colors.text },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: 24, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, maxWidth: 220 },
    toggleSmall: { minHeight: 40, paddingHorizontal: 12, borderRadius: 20 },
    toggleOn: { backgroundColor: colors.primary, borderColor: colors.primary },
    addToggle: { borderStyle: 'dashed', borderColor: colors.primary },
    toggleText: { fontSize: 14, fontWeight: '600', color: colors.text },
    addRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center', marginBottom: space.md },
    item: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    itemHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, marginBottom: space.sm },
    itemName: { flex: 1, fontSize: 15, color: colors.text, fontWeight: '600' },
    itemAmount: { fontSize: 15, color: colors.text },
    shareRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 36, gap: space.md },
    shareName: { flex: 1, fontSize: 15, color: colors.text },
    shareAmount: { fontSize: 15, fontWeight: '700', color: colors.text },
    error: { color: colors.warnText, fontSize: 13, marginTop: space.sm },
  }),
);
