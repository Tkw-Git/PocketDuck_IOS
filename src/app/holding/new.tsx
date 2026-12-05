import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { goBack } from '../../ui/nav';
import * as repo from '../../db/repo';
import { displaySymbol, resultKey, type SymbolResult } from '../../lib/marketdata';
import { marketQuotes, marketSearch } from '../../services/market';
import { fxRateFor, takeSnapshot } from '../../services/networth';
import { normaliseDate, today } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { Button, Card, Chip, Field, Label, ListRow, Muted, Screen } from '../../ui/components';
import { AmountField } from '../../ui/AmountKeypad';
import { DateField } from '../../ui/DateSheet';
import { AccountChips } from '../../ui/pickers';
import { colors, space } from '../../ui/theme';

const SUGGESTIONS = ['Maybank', 'Public Bank', 'Tenaga', 'VOO', 'Bitcoin', 'Gold'];

export default function NewHolding() {
  const { accountId } = useLocalSearchParams<{ accountId?: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SymbolResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<SymbolResult | null>(null);
  const [quote, setQuote] = useState<{ price: number; currency: string; price_myr: number } | null>(null);
  const [accounts, setAccounts] = useState<repo.Account[]>([]);
  const [invAccount, setInvAccount] = useState<string | null>(accountId ?? null);
  const [funding, setFunding] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('');
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);

  const loadAccounts = async () => {
    const a = await repo.listAccounts(db);
    setAccounts(a);
    setInvAccount((cur) => cur ?? a.find((x) => x.type === 'investment')?.id ?? null);
  };
  useEffect(() => {
    let live = true;
    repo.listAccounts(db).then((a) => {
      if (!live) return;
      setAccounts(a);
      setInvAccount((cur) => cur ?? a.find((x) => x.type === 'investment')?.id ?? null);
    });
    return () => {
      live = false;
    };
  }, [db]);

  // Debounced symbol search.
  useEffect(() => {
    if (picked || q.trim().length < 2) return;
    const h = setTimeout(async () => {
      setSearching(true);
      try {
        setResults(await marketSearch(db, q));
      } catch {
        setResults([]);
      }
      setSearching(false);
    }, 350);
    return () => clearTimeout(h);
  }, [db, q, picked]);

  const pick = async (r: SymbolResult) => {
    setPicked(r);
    setQuote(null);
    try {
      const { quotes } = await marketQuotes(db, [r.symbol]);
      const qt = quotes[0];
      if (qt) {
        setQuote(qt);
        await repo.upsertPrice(db, qt);
        setPrice(qt.price < 1 ? qt.price.toPrecision(4) : qt.price.toFixed(qt.price < 10 ? 3 : 2));
      }
    } catch {
      // price can be entered by hand
    }
  };

  const createBroker = async () => {
    const id = await repo.saveAccount(db, { name: 'Investments', type: 'investment', color: '#7E57C2' });
    await loadAccounts();
    setInvAccount(id);
  };

  const save = async () => {
    if (!picked) return;
    const n = Number(qty);
    const p = Number(price);
    const d = normaliseDate(date);
    if (!(n > 0)) return Alert.alert('Quantity', 'Enter how many units (or grams) you hold.');
    if (!(p > 0)) return Alert.alert('Price', 'Enter your average buy price per unit.');
    if (!d) return Alert.alert('Date', 'Use the format YYYY-MM-DD.');
    if (!invAccount) return Alert.alert('Account', 'Choose or create an investment account.');
    setSaving(true);
    try {
      const currency = picked.asset_class === 'stock' ? quote?.currency ?? 'MYR' : 'MYR';
      const fx = await fxRateFor(db, currency);
      const holding: repo.Holding = {
        id: '',
        account_id: invAccount,
        asset_class: picked.asset_class,
        symbol: picked.symbol,
        name: picked.name,
        exchange: picked.exchange,
        quote_currency: currency,
      };
      holding.id = await repo.saveHolding(db, { ...holding, id: undefined });
      await repo.addTrade(
        db,
        holding,
        { kind: funding ? 'buy' : 'opening', qty: n, price: p, fee: Number(fee) || 0, fx_rate: fx, trade_date: d },
        funding,
        picked.name,
      );
      await takeSnapshot(db);
      goBack(router);
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    }
    setSaving(false);
  };

  const shown = picked || q.trim().length < 2 ? [] : results;
  const invAccounts = accounts.filter((a) => a.type === 'investment');
  const cashAccounts = accounts.filter((a) => ['cash', 'bank', 'ewallet'].includes(a.type));
  const unit = picked?.asset_class === 'gold' ? 'grams' : 'units';
  const cur = picked?.asset_class === 'stock' ? quote?.currency ?? '…' : 'MYR';
  const cost = (Number(qty) || 0) * (Number(price) || 0) + (Number(fee) || 0);

  if (!picked) {
    return (
      <Screen>
        <Field value={q} onChangeText={setQ} placeholder="Search: Maybank, 1155, VOO, Bitcoin, Gold…" autoFocus autoCapitalize="none" />
        {!q ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {SUGGESTIONS.map((x) => (
              <Chip key={x} label={x} onPress={() => setQ(x)} />
            ))}
          </View>
        ) : null}
        {searching ? <ActivityIndicator color={colors.primary} style={{ margin: space.lg }} /> : null}
        <Card style={{ paddingVertical: space.xs }}>
          {shown.map((r) => (
            <ListRow
              key={resultKey(r)}
              icon={r.asset_class === 'crypto' ? 'logo-bitcoin' : r.asset_class === 'gold' ? 'diamond' : 'business'}
              title={r.name}
              subtitle={`${displaySymbol(r.symbol)} · ${r.exchange ?? ''}`}
              onPress={() => pick(r)}
            />
          ))}
          {!searching && q.length >= 2 && !shown.length ? <Muted style={{ padding: space.md }}>No matches. Bursa stocks use their code, e.g. 1155 for Maybank.</Muted> : null}
        </Card>
        <Muted style={{ fontSize: 12 }}>For EPF, ASB, unit trusts or fixed deposits, add an “Other asset” account instead — you update its value yourself.</Muted>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title="Save holding" icon="checkmark" onPress={save} loading={saving} style={{ flex: 1 }} />}>
      <Card>
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{picked.name}</Text>
        <Muted>
          {displaySymbol(picked.symbol)} · {picked.exchange}
          {quote ? ` · now ${cur} ${quote.price.toFixed(quote.price < 10 ? 3 : 2)}` : ' · fetching price…'}
        </Muted>
        <Text style={{ color: colors.primary, fontWeight: '700', marginTop: space.sm }} onPress={() => (setPicked(null), setQuote(null))}>
          Change
        </Text>
      </Card>

      <Label>Investment account</Label>
      {invAccounts.length ? <AccountChips accounts={invAccounts} value={invAccount} onChange={setInvAccount} /> : null}
      <Chip label="+ New investment account" onPress={createBroker} />

      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.sm }}>
        <View style={{ flex: 1 }}>
          <AmountField label={`Quantity (${unit})`} value={qty} onChange={setQty} prefix="" decimals={8} max={1_000_000_000} placeholder={picked.asset_class === 'stock' ? 'e.g. 1000' : '0'} />
        </View>
        <View style={{ flex: 1 }}>
          <AmountField label={`Avg price (${cur})`} value={price} onChange={setPrice} prefix="" decimals={8} max={1_000_000_000} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <AmountField label={`Fees (${cur})`} value={fee} onChange={setFee} prefix="" placeholder="0" />
        </View>
        <View style={{ flex: 1 }}>
          <DateField label="Date" value={date} onChange={setDate} />
        </View>
      </View>

      <Label>Money for this</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="I already own it" selected={!funding} onPress={() => setFunding(null)} />
      </View>
      <AccountChips accounts={cashAccounts} value={funding} onChange={setFunding} />
      <Muted style={{ marginBottom: space.lg }}>
        {funding
          ? `Moves ${cur} ${cost.toFixed(2)} from ${accounts.find((a) => a.id === funding)?.name} into your investment account as a transfer — not counted as spending, net worth stays the same.`
          : 'Records what you hold today. No money is moved.'}
      </Muted>
      {quote && Number(qty) > 0 ? <Muted style={{ marginBottom: space.md }}>Worth now ≈ {formatMoney(Math.round(Number(qty) * quote.price_myr * 100))}</Muted> : null}
    </Screen>
  );
}
