import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { goBack } from '../ui/nav';
import * as repo from '../db/repo';
import { fxRateFor, takeSnapshot } from '../services/networth';
import { positionFromTrades } from '../lib/networth';
import { normaliseDate, today } from '../lib/dates';
import { Button, Chip, Label, Muted, Screen } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { AccountChips } from '../ui/pickers';
import { space } from '../ui/theme';

type Kind = 'buy' | 'sell' | 'dividend';

export default function TradeScreen() {
  const { holdingId, kind: k } = useLocalSearchParams<{ holdingId: string; kind: Kind }>();
  const kind: Kind = k === 'sell' || k === 'dividend' ? k : 'buy';
  const db = useSQLiteContext();
  const router = useRouter();
  const [h, setH] = useState<repo.Holding | null>(null);
  const [held, setHeld] = useState(0);
  const [accounts, setAccounts] = useState<repo.Account[]>([]);
  const [funding, setFunding] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('');
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const hh = await repo.getHolding(db, holdingId);
      setH(hh);
      const trades = await repo.listTrades(db, holdingId);
      setHeld(positionFromTrades(trades.map(repo.toTradeInput)).qty);
      setAccounts((await repo.listAccounts(db)).filter((a) => ['cash', 'bank', 'ewallet'].includes(a.type)));
      const p = hh ? (await repo.cachedPrices(db)).get(hh.symbol) : null;
      if (p && kind !== 'dividend') setPrice(String(+p.price.toFixed(p.price < 10 ? 3 : 2)));
    })();
  }, [db, holdingId, kind]);

  const save = async () => {
    if (!h) return;
    const n = kind === 'dividend' ? 0 : Number(qty);
    const p = Number(price);
    const d = normaliseDate(date);
    if (kind !== 'dividend' && !(n > 0)) return Alert.alert('Quantity', 'Enter a quantity above 0.');
    if (kind === 'sell' && n > held + 1e-9) return Alert.alert('Quantity', `You only hold ${held}.`);
    if (!(p > 0)) return Alert.alert(kind === 'dividend' ? 'Amount' : 'Price', 'Enter an amount above 0.');
    if (!d) return Alert.alert('Date', 'Use the format YYYY-MM-DD.');
    setSaving(true);
    try {
      const fx = await fxRateFor(db, h.quote_currency);
      await repo.addTrade(db, h, { kind, qty: n, price: p, fee: Number(fee) || 0, fx_rate: fx, trade_date: d }, funding, h.name ?? h.symbol);
      await takeSnapshot(db);
      goBack(router);
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    }
    setSaving(false);
  };

  const cur = h?.quote_currency ?? 'MYR';
  const title = kind === 'buy' ? 'Buy more' : kind === 'sell' ? 'Sell' : 'Dividend received';
  return (
    <Screen footer={<Button title="Save" icon="checkmark" onPress={save} loading={saving} style={{ flex: 1 }} />}>
      <Stack.Screen options={{ title: `${title}${h ? ` · ${h.name ?? h.symbol}` : ''}` }} />
      {kind !== 'dividend' ? (
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <AmountField label={`Quantity${kind === 'sell' ? ` (hold ${held})` : ''}`} value={qty} onChange={setQty} prefix="" decimals={8} max={1_000_000_000} autoOpen />
          </View>
          <View style={{ flex: 1 }}>
            <AmountField label={`Price (${cur})`} value={price} onChange={setPrice} prefix="" decimals={8} max={1_000_000_000} />
          </View>
        </View>
      ) : (
        <AmountField label={`Total dividend (${cur})`} value={price} onChange={setPrice} prefix="" autoOpen />
      )}
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <AmountField label={kind === 'dividend' ? `Tax withheld (${cur})` : `Fees (${cur})`} value={fee} onChange={setFee} prefix="" placeholder="0" />
        </View>
        <View style={{ flex: 1 }}>
          <DateField label="Date" value={date} onChange={setDate} />
        </View>
      </View>
      <Label>{kind === 'buy' ? 'Paid from' : 'Paid into'}</Label>
      <View style={{ flexDirection: 'row' }}>
        <Chip label="Investment account cash" selected={!funding} onPress={() => setFunding(null)} />
      </View>
      <AccountChips accounts={accounts} value={funding} onChange={setFunding} />
      <Muted style={{ marginBottom: space.lg }}>
        {funding
          ? 'Recorded as a transfer between your own accounts, so it is not spending or income and your net worth does not jump.'
          : 'The money stays as cash inside your investment account.'}
      </Muted>
    </Screen>
  );
}
