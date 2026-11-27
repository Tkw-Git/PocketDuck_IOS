import React, { useCallback, useState } from 'react';
import { Alert, Text, useWindowDimensions, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { goBack } from '../../ui/nav';
import * as repo from '../../db/repo';
import { computeNetWorth, takeSnapshot, type HoldingValue } from '../../services/networth';
import { marketHistory } from '../../services/market';
import { positionFromTrades } from '../../lib/networth';
import { displaySymbol } from '../../lib/marketdata';
import { formatMoney, formatPct } from '../../lib/money';
import { Button, Card, ListRow, Money, Muted, Screen, Title, styles as s } from '../../ui/components';
import { LineChart } from '../../ui/charts';
import { colors, space } from '../../ui/theme';

const KIND_LABEL = { opening: 'Holding added', buy: 'Buy', sell: 'Sell', dividend: 'Dividend' } as const;

export default function HoldingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [hv, setHv] = useState<HoldingValue | null>(null);
  const [trades, setTrades] = useState<repo.Trade[]>([]);
  const [hist, setHist] = useState<number[]>([]);
  const [accName, setAccName] = useState('');

  const load = useCallback(async () => {
    const nw = await computeNetWorth(db);
    const h = nw.holdings.find((x) => x.holding.id === id) ?? null;
    setHv(h);
    setTrades(await repo.listTrades(db, id));
    if (h) {
      setAccName(nw.accounts.find((a) => a.account.id === h.holding.account_id)?.account.name ?? '');
      marketHistory(db, h.holding.symbol).then(setHist).catch(() => setHist([]));
    }
  }, [db, id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!hv) return <Screen>{null}</Screen>;
  const { holding: h, position: p, price } = hv;
  const unit = h.asset_class === 'gold' ? 'g' : 'units';
  const per = unit === 'g' ? 'g' : 'unit';
  const cur = h.quote_currency;
  // Same average-cost replay with fx = 1 gives the figures in the quote currency (e.g. USD for VOO).
  const pq = cur !== 'MYR' ? positionFromTrades(trades.map((t) => ({ ...repo.toTradeInput(t), fxRate: 1 }))) : null;
  const inQuote = (v: number) => `${cur} ${v.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const removeTrade = (t: repo.Trade) =>
    Alert.alert(`Delete this ${KIND_LABEL[t.kind].toLowerCase()}?`, t.transfer_txn_id ? 'Its money transfer will be removed too.' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await repo.deleteTrade(db, t);
          await takeSnapshot(db);
          load();
        },
      },
    ]);
  const removeHolding = () =>
    Alert.alert('Remove holding?', 'This removes the holding and its trades. Money transfers already recorded stay in your accounts.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await repo.deleteHolding(db, h.id);
          await takeSnapshot(db);
          goBack(router);
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: h.name ?? h.symbol }} />
      <Card>
        <Muted>{displaySymbol(h.symbol)} · {h.exchange} · {accName}</Muted>
        <Money cents={hv.value} style={s.big} />
        <Muted>
          {p.qty} {unit} × {price ? formatMoney(Math.round(price.price_myr * 100)) : 'no live price'}
          {price && h.quote_currency !== 'MYR' ? ` (${h.quote_currency} ${price.price.toFixed(2)})` : ''}
        </Muted>
        {price?.change_pct != null ? (
          <Text style={{ color: price.change_pct >= 0 ? colors.income : colors.expense, fontWeight: '700', marginTop: 4 }}>
            {formatPct(price.change_pct)} today ({formatMoney(hv.dayChange, 'MYR', { sign: true })})
          </Text>
        ) : null}
        {hist.length > 1 ? (
          <View style={{ marginTop: space.md }}>
            <LineChart values={hist} width={width - space.lg * 4} height={110} color={hist[hist.length - 1] >= hist[0] ? colors.income : colors.expense} labels={['30 days ago', 'Now']} />
          </View>
        ) : null}
      </Card>

      <Card>
        <Row label="Average cost" value={`${pq ? `${inQuote(pq.avgCost)} · ` : ''}${formatMoney(Math.round(p.avgCost * 100))} / ${per}`} />
        <Row label="Cost basis" value={`${pq ? `${inQuote(pq.costBasis / 100)} · ` : ''}${formatMoney(p.costBasis)}`} />
        <Row
          label="Unrealised P/L"
          value={hv.unrealisedPct !== null ? `${formatMoney(hv.unrealised, 'MYR', { sign: true })} (${formatPct(hv.unrealisedPct, 1)})` : '–'}
          color={hv.unrealised >= 0 ? colors.income : colors.expense}
        />
        {p.realised ? <Row label="Realised P/L" value={formatMoney(p.realised, 'MYR', { sign: true })} color={p.realised >= 0 ? colors.income : colors.expense} /> : null}
        {p.dividends ? <Row label="Dividends received" value={formatMoney(p.dividends)} /> : null}
        {price ? <Muted style={{ fontSize: 11, marginTop: 6 }}>Price as of {new Date(price.as_of).toLocaleString('en-MY')}. May be delayed.</Muted> : null}
      </Card>

      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
        <Button title="Buy" icon="add" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/trade', params: { holdingId: h.id, kind: 'buy' } })} />
        <Button title="Sell" icon="remove" kind="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/trade', params: { holdingId: h.id, kind: 'sell' } })} disabled={!p.qty} />
        {h.asset_class === 'stock' ? (
          <Button title="Dividend" icon="cash" kind="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/trade', params: { holdingId: h.id, kind: 'dividend' } })} />
        ) : null}
      </View>

      <Title>History</Title>
      <Card style={{ paddingVertical: space.xs }}>
        {trades.map((t) => (
          <ListRow
            key={t.id}
            title={KIND_LABEL[t.kind]}
            subtitle={`${t.trade_date}${t.transfer_txn_id ? ' · linked transfer' : ''} · tap to delete`}
            right={t.kind === 'dividend' ? `${h.quote_currency} ${t.price.toFixed(2)}` : `${t.qty} @ ${t.price}`}
            rightSub={t.fee ? `fee ${t.fee}` : undefined}
            onPress={() => removeTrade(t)}
          />
        ))}
      </Card>
      <Button title="Remove holding" kind="danger" onPress={removeHolding} style={{ marginTop: space.md }} />
    </Screen>
  );
}

function Row({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 }}>
      <Muted>{label}</Muted>
      <Text style={{ fontWeight: '700', color: color ?? colors.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}
