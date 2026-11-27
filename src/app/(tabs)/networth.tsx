// Net Worth: a top menu (Net Worth · Investments · Assets · Liabilities). Accounts show as stacked cards;
// every tab ends with its own Add button and Scan balance.
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../../db/repo';
import { computeNetWorth, refreshPrices, takeSnapshot, type NetWorth } from '../../services/networth';
import { CLASS_LABEL, dayChangePct, uninvestedCash, fillDaily, type AssetClass, type Snapshot } from '../../lib/networth';
import { addMonths, today } from '../../lib/dates';
import { formatMoney, formatPct } from '../../lib/money';
import { Banner, Button, Card, Empty, Icon, ListRow, Money, Muted, Screen, Segmented } from '../../ui/components';
import { AccountCards } from '../../ui/AccountCards';
import { Donut, Legend, LineChart, type Slice } from '../../ui/charts';
import { sheetStyles } from '../../ui/DateSheet';
import { chartPalette, colors, radius, space, themedSheet } from '../../ui/theme';
import { useAmountsHidden } from '../../ui/privacy';
import type { AccountType } from '../../db/repo';

type Range = '1M' | '6M' | '1Y' | 'ALL';
type Tab = 'networth' | 'investments' | 'assets' | 'liabilities';
const TABS: { key: Tab; label: string }[] = [
  { key: 'networth', label: 'Net Worth' },
  { key: 'investments', label: 'Investments' },
  { key: 'assets', label: 'Assets' },
  { key: 'liabilities', label: 'Liabilities' },
];
/** Tabs saved by older versions. */
const OLD_TAB: Record<string, Tab> = { overview: 'networth', trend: 'networth', accounts: 'assets', loans: 'liabilities' };
const CASH_TYPES: AccountType[] = ['cash', 'bank', 'ewallet'];
const CLASS_ORDER: AssetClass[] = ['cash', 'ewallet', 'stock', 'crypto', 'gold', 'retirement', 'property', 'other', 'receivable'];
const TAB_KEY = 'networth_tab';

type AddKey = 'bank' | 'credit' | 'holding' | 'asset' | 'loan';
type AddItem = { key: AddKey; label: string; sub: string; icon: string; color: string; go: (r: ReturnType<typeof useRouter>) => void };
const ADD_FOR: Record<Tab, AddKey[]> = {
  networth: ['bank', 'credit', 'holding', 'asset', 'loan'],
  investments: ['holding'],
  assets: ['bank', 'asset'],
  liabilities: ['credit', 'loan'],
};
const ADD_ITEMS: AddItem[] = [
  { key: 'bank', label: 'Bank, cash or e-wallet', sub: 'Maybank, TNG, cash in wallet', icon: 'wallet', color: '#1F7A5A', go: (r) => r.push({ pathname: '/account-edit', params: { id: 'new', type: 'bank' } }) },
  { key: 'credit', label: 'Credit card', sub: 'Statement and due day', icon: 'card', color: '#3E7CB1', go: (r) => r.push({ pathname: '/account-edit', params: { id: 'new', type: 'credit' } }) },
  { key: 'holding', label: 'Investment', sub: 'Bursa or US stocks, ETFs, crypto, gold', icon: 'trending-up', color: '#7E57C2', go: (r) => r.push('/holding/new') },
  { key: 'asset', label: 'Other asset', sub: 'EPF, ASB, fixed deposit, property, car', icon: 'business', color: '#E8833A', go: (r) => r.push({ pathname: '/account-edit', params: { id: 'new', type: 'asset' } }) },
  { key: 'loan', label: 'Loan', sub: 'Car, house, PTPTN, personal', icon: 'document-text', color: '#C2412D', go: (r) => r.push({ pathname: '/account-edit', params: { id: 'new', type: 'loan' } }) },
];

export default function NetWorthScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [nw, setNw] = useState<NetWorth | null>(null);
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [range, setRange] = useState<Range>('6M');
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [tab, setTabState] = useState<Tab>('networth');
  const [adding, setAdding] = useState<Tab | null>(null);
  const [owe, setOwe] = useState({ owedToMe: 0, iOwe: 0 });
  const hidden = useAmountsHidden();

  // Remember the last tab.
  useEffect(() => {
    repo.getSetting(db, TAB_KEY).then((v) => {
      const t = v ? (OLD_TAB[v] ?? v) : null;
      if (t && TABS.some((x) => x.key === t)) setTabState(t as Tab);
    });
  }, [db]);
  const setTab = (t: Tab) => {
    setTabState(t);
    repo.setSetting(db, TAB_KEY, t).catch(() => undefined);
  };

  const load = useCallback(
    async (force: boolean) => {
      // Show cached values at once, then refresh live prices.
      setNw(await computeNetWorth(db));
      setSnaps(await repo.listSnapshots(db));
      setOwe(await repo.openDebtTotals(db));
      try {
        const r = await refreshPrices(db, force);
        setErrors(r.errors);
      } catch (e) {
        setErrors([(e as Error).message]);
      }
      const fresh = await computeNetWorth(db);
      setNw(fresh);
      await takeSnapshot(db, fresh);
      setSnaps(await repo.listSnapshots(db));
    },
    [db],
  );

  useFocusEffect(
    useCallback(() => {
      load(false);
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  if (!nw) return <Screen>{null}</Screen>;

  const t = today();
  const from = range === '1M' ? addMonths(t.slice(0, 7), -1) + t.slice(7) : range === '6M' ? addMonths(t.slice(0, 7), -6) + t.slice(7) : range === '1Y' ? addMonths(t.slice(0, 7), -12) + t.slice(7) : snaps[0]?.date ?? t;
  const firstSnap = snaps[0]?.date ?? t;
  const series = fillDaily(snaps, from < firstSnap ? firstSnap : from, t);
  const chartW = width - space.lg * 4;
  const periodStart = series[0]?.net ?? nw.net;
  const periodChange = nw.net - periodStart;

  const slices: Slice[] = CLASS_ORDER.filter((c) => nw.byClass[c] > 0).map((c, i) => ({ key: c, value: nw.byClass[c], color: chartPalette[i % chartPalette.length], label: CLASS_LABEL[c] }));
  const holdings = nw.holdings.filter((h) => h.position.qty > 0);
  const cashLines = uninvestedCash(nw.accounts);
  const assetAccounts = nw.accounts.filter((a) => a.account.type === 'asset' && !a.account.archived);
  const cashAccounts = nw.accounts.filter((a) => CASH_TYPES.includes(a.account.type) && !a.account.archived);
  const pocketCash = cashAccounts.filter((a) => a.account.type === 'cash');
  const bankAccounts = cashAccounts.filter((a) => a.account.type !== 'cash');
  const loans = nw.accounts.filter((a) => a.account.type === 'loan' && !a.account.archived);
  const cards = nw.accounts.filter((a) => a.account.type === 'credit' && !a.account.archived);
  const dayPct = dayChangePct(nw.dayChange, nw.pricedValue);
  const updated = nw.pricesAsOf ? new Date(nw.pricesAsOf).toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit' }) : null;

  const counted = (a: (typeof nw.accounts)[number]) => a.account.include_in_networth;
  const accountsTotal = nw.accounts
    .filter((a) => ['cash', 'bank', 'ewallet'].includes(a.account.type) && counted(a) && !a.account.archived)
    .reduce((s, a) => s + a.value, 0);
  const investTotal = holdings.reduce((s, h) => s + h.value, 0) + cashLines.reduce((s, a) => s + a.cash, 0);
  const assetsTotal = assetAccounts.filter(counted).reduce((s, a) => s + a.value, 0);
  const debtTotal = [...loans, ...cards].filter(counted).reduce((s, a) => s + Math.max(0, -a.value), 0) + owe.iOwe;

  const summaryRow = (label: string, icon: string, cents: number, go: Tab | null, sub?: string, debt = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${hidden ? '' : formatMoney(cents)}. ${go ? 'Open' : ''}`}
      onPress={go ? () => setTab(go) : () => router.push('/people')}
      style={({ pressed }) => [st.sumRow, pressed && { backgroundColor: colors.pressed }]}
    >
      <Icon name={icon} size={20} color={debt ? colors.expense : colors.primary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.sumLabel}>{label}</Text>
        {sub ? <Text style={st.sumSub}>{sub}</Text> : null}
      </View>
      <Money cents={debt ? -cents : cents} style={[st.sumValue, debt && cents ? { color: colors.expense } : null]} />
      <Icon name="chevron-forward" size={18} color={colors.sub} />
    </Pressable>
  );

  const trend = (
    <>
      <Text style={[st.secLabel, { marginTop: space.md, marginBottom: 6, paddingHorizontal: space.xs }]}>TREND</Text>
      <Card>
        <Segmented value={range} onChange={setRange} options={(['1M', '6M', '1Y', 'ALL'] as Range[]).map((r) => ({ value: r, label: r === 'ALL' ? 'All' : r }))} />
        {series.length >= 2 ? (
          <>
            <Text style={{ color: periodChange >= 0 ? colors.income : colors.expense, fontWeight: '700', marginBottom: space.sm }}>
              {hidden ? '••••' : formatMoney(periodChange, 'MYR', { sign: true })} {periodStart && !hidden ? `(${formatPct(periodChange / Math.max(1, Math.abs(periodStart)))})` : ''} since {series[0].date}
            </Text>
            <LineChart values={series.map((x) => x.net / 100)} width={chartW} labels={[series[0].date, 'Today']} format={(v) => (hidden ? '••••' : formatMoney(Math.round(v * 100), 'MYR', { compact: true }))} />
          </>
        ) : (
          <Muted>Your net worth history starts today. PocketDuck saves one point a day, so the chart fills in over time.</Muted>
        )}
      </Card>
    </>
  );

  /** Every tab ends with its Add button and Scan balance. */
  const bottom = (title: string, from: Tab) => (
    <View style={st.bottom}>
      <Button title={title} icon="add" onPress={() => (from === 'investments' ? router.push('/holding/new') : setAdding(from))} />
      <Button title="Scan balance" icon="scan-outline" kind="secondary" onPress={() => router.push('/scan-balance')} style={{ marginTop: space.sm }} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Top menu */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.tabBar} contentContainerStyle={st.tabBarInner} accessibilityRole="tablist">
        {TABS.map((x) => (
          <Pressable key={x.key} accessibilityRole="tab" accessibilityState={{ selected: tab === x.key }} onPress={() => setTab(x.key)} style={[st.tab, tab === x.key && st.tabOn]}>
            <Text style={[st.tabText, tab === x.key && st.tabTextOn]}>{x.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {tab === 'networth' ? (
          <>
            <View style={st.hero}>
              <Text style={st.heroLabel}>TOTAL NET WORTH</Text>
              <Money cents={nw.net} fit style={st.heroAmt} />
              {nw.dayChange && !hidden ? (
                <Text style={{ color: nw.dayChange >= 0 ? '#9BE3BF' : '#FFB4A6', fontWeight: '700', marginTop: 2 }}>
                  {formatMoney(nw.dayChange, 'MYR', { sign: true })} {dayPct !== null ? `(${formatPct(dayPct)}) ` : ''}today from investments
                </Text>
              ) : null}
              <View style={st.heroSplit}>
                <View style={{ flex: 1 }}>
                  <Text style={st.heroSmall}>ASSETS</Text>
                  <Money cents={nw.assets} style={st.heroSub} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.heroSmall}>DEBT</Text>
                  <Money cents={nw.liabilities} style={st.heroSub} />
                </View>
              </View>
            </View>
            <Card style={{ paddingVertical: 0, paddingHorizontal: space.md }}>
              {summaryRow('Cash & Bank', 'wallet-outline', accountsTotal, 'assets', 'Cash, bank, e-wallet')}
              {summaryRow('Investments', 'trending-up-outline', investTotal, 'investments', nw.dayChange && !hidden ? `${formatMoney(nw.dayChange, 'MYR', { sign: true })} today` : undefined)}
              {assetAccounts.length ? summaryRow('Other assets', 'business-outline', assetsTotal, 'assets', 'EPF, ASB, FD, property') : null}
              {owe.owedToMe ? summaryRow('Owed to you', 'people-outline', owe.owedToMe, null, 'From split bills') : null}
              {summaryRow('Loans & cards', 'document-text-outline', debtTotal, 'liabilities', undefined, true)}
            </Card>
            {slices.length ? (
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
                <Donut data={slices} size={110} thickness={18} />
                <View style={{ flex: 1 }}>
                  <Legend data={slices} format={(v) => (hidden ? '••••' : formatMoney(v, 'MYR', { compact: true }))} />
                </View>
              </Card>
            ) : null}
            {!nw.accounts.length ? <Empty icon="add-circle-outline" text="Nothing here yet. Add a bank account, investment, asset or loan below." /> : null}
            {trend}
            {bottom('Add', 'networth')}
          </>
        ) : null}

        {tab === 'assets' ? (
          <>
            <Text style={st.bigLabel}>Total assets</Text>
            <Money cents={accountsTotal + assetsTotal} fit style={[st.bigTotal, accountsTotal + assetsTotal < 0 ? { color: colors.expense } : null]} />
            {pocketCash.length ? <AccountCards title="Cash" label="Cash" list={pocketCash} /> : null}
            <AccountCards title="Bank & e-wallet" label="Bank & e-wallet" list={bankAccounts} emptyText="No bank or e-wallet accounts yet." />
            <AccountCards title="Other assets" label="Other asset" list={assetAccounts} emptyText="EPF / KWSP, ASB, unit trusts, fixed deposits, property, car." />
            {bottom('Add account', 'assets')}
          </>
        ) : null}

        {tab === 'investments' ? (
          <>
            {errors.length ? <Banner kind="warn" text={`Some prices could not be updated (showing last known): ${errors.slice(0, 2).join('; ')}`} /> : null}
            {nw.unpriced ? <Banner kind="warn" text={`${nw.unpriced} holding${nw.unpriced > 1 ? 's have' : ' has'} no live price yet — valued at cost. Pull down to retry.`} /> : null}
            <View style={st.secHead}>
              <Text style={st.secLabel}>HOLDINGS</Text>
              <Money cents={investTotal} style={st.secTotal} />
            </View>
            <Card style={{ paddingVertical: space.xs }}>
              {cashLines.map((a) => (
                <ListRow
                  key={`cash-${a.account.id}`}
                  icon="cash-outline"
                  iconColor={colors.sub}
                  title={`Cash in ${a.account.name}`}
                  subtitle="Not invested: sale proceeds, dividends, top-ups"
                  right={<Money cents={a.cash} style={{ fontWeight: '700' }} />}
                  onPress={() => router.push({ pathname: '/account/[id]', params: { id: a.account.id } })}
                />
              ))}
              {holdings.length ? (
                holdings.map((h) => (
                  <ListRow
                    key={h.holding.id}
                    title={h.holding.name ?? h.holding.symbol}
                    subtitle={`${trimQty(h.position.qty)} ${h.holding.asset_class === 'gold' ? 'g' : 'units'} · ${h.price ? formatMoney(Math.round(h.price.price_myr * 100)) : 'no price'}${h.price?.change_pct != null ? ` ${formatPct(h.price.change_pct)}` : ''}`}
                    right={<Money cents={h.value} style={{ fontWeight: '700' }} />}
                    rightSub={
                      h.unrealisedPct !== null && !hidden ? (
                        <Text style={{ fontSize: 12, color: h.unrealised >= 0 ? colors.income : colors.expense }}>
                          {formatMoney(h.unrealised, 'MYR', { sign: true })} ({formatPct(h.unrealisedPct, 1)})
                        </Text>
                      ) : undefined
                    }
                    onPress={() => router.push({ pathname: '/holding/[id]', params: { id: h.holding.id } })}
                  />
                ))
              ) : cashLines.length ? null : (
                <Empty icon="trending-up-outline" text="Add Bursa or US stocks, ETFs, crypto or gold. Prices update live." action={<Button title="Add investment" icon="add" onPress={() => router.push('/holding/new')} />} />
              )}
            </Card>
            <Muted style={{ fontSize: 11 }}>
              Prices from Yahoo Finance (stocks, ETFs, gold) and CoinGecko (crypto), converted with ECB rates. They can be delayed and are for tracking only.
              {updated ? ` Updated ${updated}.` : ''} Pull down to refresh, or{' '}
              <Text style={{ color: colors.primary, fontWeight: '700' }} onPress={onRefresh}>
                refresh now
              </Text>
              .
            </Muted>
            {bottom('Add investment', 'investments')}
          </>
        ) : null}

        {tab === 'liabilities' ? (
          <>
            <Text style={st.bigLabel}>Total owed</Text>
            <Money cents={debtTotal} fit style={[st.bigTotal, debtTotal ? { color: colors.expense } : null]} />
            <AccountCards title="Credit cards" label="Credit card" list={cards} debt emptyText="No credit cards." />
            <AccountCards title="Loans" label="Loan" list={loans} debt emptyText="No loans. Car, house, PTPTN or personal loans go here." />
            {owe.iOwe ? (
              <Card style={{ paddingVertical: space.xs }}>
                <ListRow icon="people-outline" iconColor={colors.expense} title="You owe friends" subtitle="From split bills" right={<Money cents={owe.iOwe} style={{ fontWeight: '700', color: colors.expense }} />} onPress={() => router.push('/people')} />
              </Card>
            ) : null}
            {bottom('Add liability', 'liabilities')}
          </>
        ) : null}
      </Screen>

      {/* Add sheet (from the bottom buttons) */}
      <Modal visible={!!adding} transparent animationType="slide" onRequestClose={() => setAdding(null)}>
        <Pressable style={sheetStyles.backdrop} onPress={() => setAdding(null)} accessibilityLabel="Close" />
        <View style={sheetStyles.sheet}>
          <View style={sheetStyles.handle} />
          <Text style={st.sheetTitle}>{adding === 'liabilities' ? 'Add a liability' : adding === 'assets' ? 'Add an account' : 'Add to net worth'}</Text>
          {ADD_ITEMS.filter((x) => ADD_FOR[adding ?? 'networth'].includes(x.key)).map((x) => (
            <Pressable
              key={x.key}
              accessibilityRole="button"
              onPress={() => {
                setAdding(null);
                x.go(router);
              }}
              style={({ pressed }) => [st.addRow, pressed && { backgroundColor: colors.pressed }]}
            >
              <View style={[st.addIcon, { backgroundColor: x.color + '22' }]}>
                <Icon name={x.icon} size={20} color={x.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.addLabel}>{x.label}</Text>
                <Text style={st.addSub}>{x.sub}</Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.sub} />
            </Pressable>
          ))}
        </View>
      </Modal>
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    bottom: { marginTop: space.lg, marginBottom: space.xl },
    bigLabel: { fontSize: 13, color: colors.sub, marginTop: space.xs },
    bigTotal: { fontSize: 32, fontWeight: '800', color: colors.text, marginBottom: space.lg },
    tabBar: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, backgroundColor: colors.bg },
    tabBarInner: { paddingHorizontal: space.md, gap: space.xs },
    tab: { minHeight: 48, paddingHorizontal: space.md, justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent' },
    tabOn: { borderBottomColor: colors.primary },
    tabText: { fontSize: 15, fontWeight: '600', color: colors.sub },
    tabTextOn: { color: colors.primary, fontWeight: '800' },
    hero: { backgroundColor: '#0F3D33', borderRadius: radius.lg + 4, padding: space.lg, marginBottom: space.md },
    heroLabel: { color: '#A8C7BD', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
    heroAmt: { color: '#fff', fontSize: 32, fontWeight: '800', marginTop: 4 },
    heroSplit: { flexDirection: 'row', marginTop: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#3B6B5F' },
    heroSmall: { color: '#A8C7BD', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
    heroSub: { color: '#fff', fontSize: 16, fontWeight: '800', marginTop: 2 },
    sumRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    sumLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
    sumSub: { fontSize: 12, color: colors.sub, marginTop: 1 },
    sumValue: { fontSize: 15, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
    secHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.sm, marginBottom: 6, paddingHorizontal: space.xs },
    secLabel: { fontSize: 12, fontWeight: '800', color: colors.sub, letterSpacing: 0.6 },
    secTotal: { fontSize: 12, fontWeight: '700', color: colors.sub },
    sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.text, marginBottom: space.sm },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingVertical: space.sm, borderRadius: radius.md },
    addIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    addLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
    addSub: { fontSize: 13, color: colors.sub },
  }),
);

function trimQty(q: number) {
  return Number.isInteger(q) ? String(q) : q.toFixed(q < 1 ? 6 : 4).replace(/0+$/, '').replace(/\.$/, '');
}
