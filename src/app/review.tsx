// Review queue: everything caught for you (bank notifications, scans, screenshots) waits here until you add it.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import { formatMoney, parseAmount } from '../lib/money';
import { dayLabel, normaliseDate, shortDate } from '../lib/dates';
import { merchantKey } from '../lib/merchant';
import { Banner, Button, Empty, Icon, Label, Muted, Screen, Segmented, styles as s } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { AccountChips } from '../ui/pickers';
import { CategoryGrid } from '../ui/CategoryGrid';
import { loadLookups, useFocusData, type Lookups } from '../ui/hooks';
import { MASK, useAmountsHidden } from '../ui/privacy';
import { toast } from '../ui/toast';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { cardColor } from '../lib/banks';
import { useSaveGuard } from '../ui/useSaveGuard';

type Filter = 'all' | 'notification' | 'scan';
const isNotif = (x: repo.Suggestion) => x.source === 'notification';

export default function Review() {
  const router = useRouter();
  const { data, error, reload, db } = useFocusData(async (d) => {
    const [lk, items] = await Promise.all([loadLookups(d), repo.listSuggestions(d)]);
    const dups = new Map<string, repo.Txn>();
    for (const id of items.map((i) => i.duplicate_of).filter(Boolean) as string[]) {
      const t = await repo.getTransaction(d, id);
      if (t) dups.set(id, t);
    }
    return { lk, items, dups };
  });
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  // "Add all" runs once per list: a second tap before the list reloads would add the same drafts again.
  const addingAll = useSaveGuard();
  useEffect(() => {
    addingAll.release(); // fresh list: nothing in it is saved yet
  }, [data, addingAll]);

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load the Review queue." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }
  const { lk, items, dups } = data;
  const defaultAccount = lk.accounts.find((a) => !a.archived)?.id ?? null;

  if (!items.length) {
    return (
      <Screen>
        <Empty
          icon="checkmark-done-circle-outline"
          text={Platform.OS === 'android' ? 'Nothing to check. New bank notifications and scans land here.' : 'Nothing to check. New scans land here.'}
          action={
            <View style={{ gap: space.sm, alignSelf: 'stretch', marginTop: space.sm }}>
              <Button title="Scan a receipt" icon="camera-outline" onPress={() => router.push('/scan')} />
              {Platform.OS === 'android' && (
                <Button title="Set up bank notifications" icon="notifications-outline" kind="secondary" onPress={() => router.push('/bank-notifications')} />
              )}
            </View>
          }
        />
      </Screen>
    );
  }

  const nNotif = items.filter(isNotif).length;
  const shown = items.filter((x) => filter === 'all' || (filter === 'notification' ? isNotif(x) : !isNotif(x)));
  // "Look right": not a possible duplicate, has an amount and an account, and a category (or is a transfer).
  const sure = shown.filter((x) => !x.duplicate_of && x.payload.amount > 0 && (x.payload.accountId ?? (isNotif(x) ? null : defaultAccount)) && (x.payload.transfer || x.payload.categoryId));

  const addAll = addingAll.wrap(async (): Promise<boolean> => {
    if (!defaultAccount) {
      Alert.alert('Account', 'Add an account first (More → Accounts).');
      return false;
    }
    setBusy(true);
    try {
      for (const x of sure) await repo.confirmSuggestion(db, x, defaultAccount);
      toast(`${sure.length} added`);
      return true; // stays guarded until the reloaded list arrives
    } finally {
      setBusy(false);
      reload();
    }
  });

  // Group by the day of the transaction, newest first.
  const days = new Map<string, repo.Suggestion[]>();
  for (const it of [...shown].sort((a, b) => (b.payload.date + (b.payload.time ?? '')).localeCompare(a.payload.date + (a.payload.time ?? '')))) {
    days.set(it.payload.date, [...(days.get(it.payload.date) ?? []), it]);
  }

  return (
    <Screen>
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: `All ${items.length}` },
          { value: 'notification', label: `Notifications ${nNotif}` },
          { value: 'scan', label: `Scans ${items.length - nNotif}` },
        ]}
      />
      {!shown.length ? <Empty icon="filter-outline" text="Nothing here with this filter." /> : null}
      {[...days.entries()].map(([day, list]) => (
        <View key={day} style={{ marginBottom: space.md }}>
          <Text style={st.day}>{dayLabel(day).toUpperCase()}</Text>
          {list.map((it) => (
            <ReviewCard key={it.id} it={it} lk={lk} dup={it.duplicate_of ? dups.get(it.duplicate_of) ?? null : null} fallbackAccount={defaultAccount} onDone={reload} />
          ))}
        </View>
      ))}
      {sure.length > 1 ? (
        <Button title={`Add all ${sure.length} that look right`} icon="checkmark-done" onPress={addAll} loading={busy} style={{ marginTop: space.sm }} />
      ) : null}
      <Muted style={{ marginTop: space.md, fontSize: 12 }}>Category changes teach PocketDuck for next time.</Muted>
    </Screen>
  );
}

function sourceLine(it: repo.Suggestion): { tile: string | null; icon: string; text: string } {
  const p = it.payload;
  const at = p.time ? ` · ${p.time}` : '';
  if (p.notif) return { tile: initials(p.notif.label), icon: 'notifications-outline', text: `${p.notif.label}${at}` };
  if (it.source === 'screenshot') return { tile: null, icon: 'phone-portrait-outline', text: `Screenshot${at}` };
  if (it.source === 'import') return { tile: null, icon: 'document-text-outline', text: 'Import' };
  if (it.source === 'shared-text') return { tile: null, icon: 'share-social-outline', text: `Shared text${at}` };
  return { tile: null, icon: 'receipt-outline', text: `Receipt${at}` };
}

function ReviewCard({ it, lk, dup, fallbackAccount, onDone }: { it: repo.Suggestion; lk: Lookups; dup: repo.Txn | null; fallbackAccount: string | null; onDone: () => void }) {
  const db = useSQLiteContext();
  const hidden = useAmountsHidden();
  const p = it.payload;
  const [type, setType] = useState<'expense' | 'income'>(p.type);
  const [amount, setAmount] = useState((p.amount / 100).toFixed(2));
  const [merchant, setMerchant] = useState(p.merchant);
  const [date, setDate] = useState(p.date);
  const [category, setCategory] = useState<string | null>(p.categoryId);
  const [account, setAccount] = useState<string | null>(p.accountId ?? (isNotif(it) ? null : fallbackAccount));
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  // Once added, the card leaves the list; until then a second tap must not add it again.
  const saving = useSaveGuard();

  const transfer = p.transfer;
  const src = sourceLine(it);
  const cat = category ? lk.category.get(category) : null;
  const acc = account ? lk.account.get(account) : null;
  const cents = parseAmount(amount) ?? 0;
  const amountText = hidden ? MASK : `${transfer ? '' : type === 'income' ? '+' : '−'}${formatMoney(cents).replace('-', '')}`;
  const title = transfer ? `${lk.account.get(transfer.from)?.name ?? 'Account'} → ${lk.account.get(transfer.to)?.name ?? 'Account'}` : merchant || 'Unknown';

  const save = saving.wrap(async (): Promise<boolean> => {
    const d = normaliseDate(date);
    if (!cents) {
      Alert.alert('Amount', 'Enter an amount above 0.');
      return false;
    }
    if (!d) {
      Alert.alert('Date', 'Choose a date.');
      return false;
    }
    if (!account && !transfer) {
      setExpanded(true);
      Alert.alert('Account', 'Choose the account for this payment.');
      return false;
    }
    setBusy(true);
    try {
      const payload: repo.SuggestionPayload = { ...p, type, amount: cents, merchant: merchant.trim(), merchantKey: merchantKey(merchant), date: d, categoryId: category, accountId: account };
      await repo.updateSuggestion(db, it.id, payload);
      await repo.confirmSuggestion(db, { ...it, payload }, account ?? fallbackAccount ?? '');
      toast(`Added ${formatMoney(cents)} · ${transfer ? 'Transfer' : cat?.name ?? 'Uncategorised'}`);
      onDone();
      return true;
    } finally {
      setBusy(false);
    }
  });
  const dismiss = async () => {
    await repo.setSuggestionStatus(db, it.id, 'dismissed');
    onDone();
  };

  return (
    <View style={st.card}>
      <View style={st.srcRow}>
        {src.tile ? (
          <View style={st.tile}>
            <Text style={st.tileText}>{src.tile}</Text>
          </View>
        ) : (
          <View style={[st.tile, { backgroundColor: colors.segment }]}>
            <Icon name={src.icon} size={16} color={colors.sub} />
          </View>
        )}
        <Text style={st.srcText} numberOfLines={1}>{src.text}</Text>
        {dup ? (
          <View style={st.badge}>
            <Icon name="alert-circle" size={14} color={colors.warnText} />
            <Text style={st.badgeText}>Duplicate?</Text>
          </View>
        ) : null}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${amountText}. Edit`} onPress={() => setExpanded((v) => !v)} style={st.main}>
        {it.image_uri ? <Image source={{ uri: it.image_uri }} style={st.thumb} resizeMode="cover" /> : null}
        <Text style={st.title} numberOfLines={2}>{title}</Text>
        <Text style={[st.amount, { color: transfer ? colors.text : type === 'income' ? colors.income : colors.expense }]}>{amountText}</Text>
      </Pressable>

      {transfer ? (
        <Muted style={{ marginBottom: space.sm }}>Money moved between your accounts (both apps reported it). Saved as a transfer, not spending.</Muted>
      ) : (
        <View style={st.chips}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Category ${cat?.name ?? 'none'}. Change`} onPress={() => setExpanded(true)} style={st.chip}>
            <Icon name={cat?.icon ?? 'help-circle-outline'} size={14} color={cat?.color ?? colors.sub} />
            <Text style={[st.chipText, !cat && { color: colors.warnText }]} numberOfLines={1}>{cat?.name ?? 'Pick a category'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Account ${acc?.name ?? 'none'}. Change`} onPress={() => setExpanded(true)} style={st.chip}>
            <Icon name={acc?.icon ?? 'wallet-outline'} size={14} color={acc ? cardColor(acc) : colors.sub} />
            <Text style={st.chipText} numberOfLines={1}>{acc?.name ?? 'Choose account'}</Text>
          </Pressable>
        </View>
      )}

      {dup ? <Banner kind="warn" text={`Same as ${dup.merchant || 'a transaction'} ${hidden ? MASK : formatMoney(dup.amount)} on ${shortDate(dup.date)}`} /> : null}
      {p.warning ? <Banner kind="warn" text={p.warning} /> : null}

      {expanded && !transfer ? (
        <View style={{ marginTop: space.sm }}>
          <Segmented value={type} onChange={setType} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />
          <AmountField label="Amount" value={amount} onChange={setAmount} />
          <DateField label="Date" value={date} onChange={setDate} />
          <Label>{type === 'income' ? 'From' : 'Shop'}</Label>
          <TextInput value={merchant} onChangeText={setMerchant} style={[s.input, { marginBottom: space.md }]} accessibilityLabel="Shop or payer" />
          <Label>Category</Label>
          <CategoryGrid categories={lk.categories} kind={type} value={category} onChange={setCategory} />
          <Label>Account</Label>
          <AccountChips accounts={lk.accounts} value={account} onChange={setAccount} />
        </View>
      ) : null}

      <View style={st.actions}>
        <Button title={dup ? 'Remove' : 'Dismiss'} kind="ghost" style={{ flex: 1 }} onPress={dismiss} />
        <Button title={dup ? 'Keep both' : 'Add'} icon="checkmark" style={{ flex: 1 }} onPress={save} loading={busy} />
      </View>
    </View>
  );
}

const initials = (label: string) =>
  label
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

const st = themedSheet(() =>
  StyleSheet.create({
    day: { fontSize: 12, fontWeight: '700', color: colors.sub, letterSpacing: 0.4, marginBottom: space.sm, marginTop: space.sm },
    card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
    srcRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
    tile: { width: 28, height: 28, borderRadius: radius.sm, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
    tileText: { color: colors.primary, fontWeight: '800', fontSize: 11 },
    srcText: { flex: 1, color: colors.sub, fontSize: 13, fontWeight: '600' },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.warnSoft },
    badgeText: { color: colors.warnText, fontSize: 12, fontWeight: '700' },
    main: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, marginBottom: space.sm },
    thumb: { width: 44, height: 56, borderRadius: radius.sm, backgroundColor: colors.segment },
    title: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
    amount: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.line, maxWidth: 200 },
    chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
    actions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  }),
);
