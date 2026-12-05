// Trip report: total and per day, spending by category (with %), every day of the trip, the biggest records,
// what was paid in each currency, and a share image.
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, Card, Empty, Icon, Money, Muted, ProgressBar, Screen } from '../ui/components';
import { Donut } from '../ui/charts';
import { loadLookups, useFocusData, type Lookups } from '../ui/hooks';
import { TxnRow } from '../ui/TxnRow';
import { MASK, useAmountsHidden } from '../ui/privacy';
import { ShareSheet, type ShareContent } from '../ui/ShareCard';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { getTrip, tripTransactions, type Trip } from '../services/trips';
import type { Txn } from '../db/repo';
import { currencyInfo, effectiveRate, formatForeign, rateLabel, shareLabel, tripLength, tripReport, tripStatus, type TripReport } from '../lib/trips';
import { formatMoney } from '../lib/money';
import { longDate, shortDate, today, weekdayShort } from '../lib/dates';

const records = (n: number) => `${n} record${n === 1 ? '' : 's'}`;
const dayName = (date: string) => `${weekdayShort(date)}, ${shortDate(date)}`;

export default function TripReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hidden = useAmountsHidden();
  const [share, setShare] = useState<ShareContent | null>(null);
  const { data, error, reload } = useFocusData(
    async (db) => {
      const [trip, txns, lk] = await Promise.all([getTrip(db, id), tripTransactions(db, id), loadLookups(db)]);
      return { trip, txns, lk };
    },
    [id],
  );

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load this trip." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Screen>
    );
  }
  const { trip, txns, lk } = data;
  if (!trip) return <Screen><Empty icon="airplane-outline" text="This trip was deleted." /></Screen>;

  const t = today();
  const status = tripStatus(trip, t);
  const r = tripReport(trip, txns, t);
  const sum = r.summary;
  const money = (c: number) => (hidden ? MASK : formatMoney(c));
  const foreign = (minor: number, code: string) => (hidden ? '••••' : formatForeign(minor, code));
  const catName = (key: string | null) => (key ? lk.category.get(key)?.name : null) ?? 'Uncategorised';
  const catColor = (key: string | null) => (key ? lk.category.get(key)?.color : null) || colors.muted;
  const dayMax = Math.max(1, r.outside.rm, ...r.days.map((d) => d.rm)); // the Other dates row shares the scale
  const showCurrencies = r.currencies.some((c) => c.code !== 'MYR');
  const openShare = () => setShare(shareContent(trip, r, lk));

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: 'Trip report',
          headerRight: txns.length
            ? () => (
                <Pressable accessibilityRole="button" accessibilityLabel="Share report" hitSlop={8} onPress={openShare} style={st.headerBtn}>
                  <Icon name="share-social-outline" size={22} color={colors.primary} />
                </Pressable>
              )
            : undefined,
        }}
      />

      <Card>
        <Text style={st.name} numberOfLines={2}>{trip.name}</Text>
        <Muted>
          {longDate(trip.start_date)} – {longDate(trip.end_date)} · {status.label}
        </Muted>
        <View style={st.amounts}>
          <Money cents={sum.rm} fit style={st.total} />
          {trip.currency !== 'MYR' && sum.foreign ? <Text style={st.foreign}>{foreign(sum.foreign, trip.currency)}</Text> : null}
        </View>
        <View style={st.stats}>
          <Stat label={`Per ${r.outside.count ? 'trip day' : 'day'}${status.phase === 'now' ? ' so far' : ''}`} value={money(sum.perDay)} wide />
          <Stat label="Days" value={String(tripLength(trip))} />
          <Stat label="Records" value={String(r.count)} />
        </View>
        {sum.budgetUsed !== null ? (
          <View style={{ marginTop: space.md }}>
            <ProgressBar value={sum.budgetUsed} color={sum.budgetUsed > 1 ? colors.danger : colors.primary} label="Trip budget used" />
            <Muted style={{ marginTop: 4 }}>
              {Math.round(sum.budgetUsed * 100)}% of {money(trip.budget!)} budget
              {sum.budgetUsed <= 1 ? ` · ${money(trip.budget! - sum.rm)} left` : ` · ${money(sum.rm - trip.budget!)} over`}
            </Muted>
          </View>
        ) : null}
      </Card>

      {!txns.length ? (
        <Empty icon="receipt-outline" text={status.phase === 'upcoming' ? 'Nothing yet. The report fills in as you add spending during the trip.' : 'No spending recorded for this trip.'} />
      ) : (
        <>
          <Text style={st.section}>By category</Text>
          <Card>
            <View style={st.donut}>
              <Donut
                size={150}
                data={r.byCategory.map((c) => ({ key: c.key ?? 'none', value: c.rm, color: catColor(c.key), label: catName(c.key) }))}
                center={
                  <View style={{ alignItems: 'center' }}>
                    <Text style={st.donutBig}>{r.byCategory.length}</Text>
                    <Text style={st.donutSub}>{r.byCategory.length === 1 ? 'category' : 'categories'}</Text>
                  </View>
                }
              />
            </View>
            {r.byCategory.map((c) => (
              <View
                key={c.key ?? 'none'}
                style={st.catRow}
                accessible
                accessibilityLabel={`${catName(c.key)}, ${money(c.rm)}, ${shareLabel(c.share)}, ${records(c.count)}`}
              >
                <View style={[st.dot, { backgroundColor: catColor(c.key) }]} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.rowTitle} numberOfLines={1}>{catName(c.key)}</Text>
                  <Muted style={st.small}>{records(c.count)}</Muted>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={st.rowAmount}>{money(c.rm)}</Text>
                  <Text style={st.pct}>{shareLabel(c.share)}</Text>
                </View>
              </View>
            ))}
          </Card>

          <Text style={st.section}>Day by day</Text>
          <Card>
            {r.days.map((d) => (
              <View
                key={d.date}
                style={st.dayRow}
                accessible
                accessibilityLabel={`Day ${d.day}, ${dayName(d.date)}, ${d.future ? 'not yet' : money(d.rm)}`}
              >
                <View style={st.dayLabel}>
                  <Text style={[st.dayNum, d.future && { color: colors.faint }]}>Day {d.day}</Text>
                  <Text style={[st.dayDate, d.future && { color: colors.faint }]} numberOfLines={1}>{dayName(d.date)}</Text>
                </View>
                <View style={st.track}>
                  {d.rm > 0 ? <View style={[st.fill, { width: `${(d.rm / dayMax) * 100}%` }]} /> : null}
                </View>
                <Text style={[st.dayAmount, (d.future || !d.rm) && { color: colors.faint, fontWeight: '600' }]}>{d.future && !d.rm ? '—' : money(d.rm)}</Text>
              </View>
            ))}
            {r.outside.count ? (
              <View style={st.dayRow} accessible accessibilityLabel={`Before or after the trip, ${money(r.outside.rm)}`}>
                <View style={st.dayLabel}>
                  <Text style={st.dayNum}>Other dates</Text>
                  <Text style={st.dayDate} numberOfLines={1}>{r.outside.count === 1 ? '1 record' : `${r.outside.count} records`}</Text>
                </View>
                <View style={st.track}>
                  {r.outside.rm > 0 ? <View style={[st.fill, { width: `${(r.outside.rm / dayMax) * 100}%`, backgroundColor: colors.muted }]} /> : null}
                </View>
                <Text style={st.dayAmount}>{money(r.outside.rm)}</Text>
              </View>
            ) : null}
            {r.busiest || r.noSpendDays ? (
              <View style={st.dayNotes}>
                {r.busiest ? (
                  <Muted>
                    Busiest: Day {r.busiest.day} · {dayName(r.busiest.date)} · {money(r.busiest.rm)}
                  </Muted>
                ) : null}
                {r.noSpendDays ? <Muted>{r.noSpendDays} day{r.noSpendDays === 1 ? '' : 's'} with no spending</Muted> : null}
              </View>
            ) : null}
          </Card>

          <Text style={st.section}>Biggest expenses</Text>
          <Card style={{ paddingVertical: 0 }}>
            {r.biggest.map((x) => (
              <TxnRow key={x.id} t={x} lk={lk} showDate />
            ))}
          </Card>

          {showCurrencies ? (
            <>
              <Text style={st.section}>Currencies</Text>
              <Card>
                {r.currencies.map((c) => {
                  const rate = c.code === 'MYR' ? null : effectiveRate(c.foreign, c.code, c.rm);
                  return (
                    <View key={c.code} style={st.curRow} accessible accessibilityLabel={`${currencyInfo(c.code).name}, ${records(c.count)}, ${c.code === 'MYR' ? money(c.rm) : `${foreign(c.foreign, c.code)}, ${money(c.rm)}`}`}>
                      <View style={st.curBadge}>
                        <Text style={st.curCode}>{c.code === 'MYR' ? 'RM' : c.code}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={st.rowTitle} numberOfLines={1}>{c.code === 'MYR' ? 'Paid in RM' : currencyInfo(c.code).name}</Text>
                        <Muted style={st.small}>{[records(c.count), rate ? rateLabel(c.code, rate) : null].filter(Boolean).join(' · ')}</Muted>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={st.rowAmount}>{c.code === 'MYR' ? money(c.rm) : foreign(c.foreign, c.code)}</Text>
                        {c.code !== 'MYR' ? <Text style={st.pct}>{money(c.rm)}</Text> : null}
                      </View>
                    </View>
                  );
                })}
              </Card>
            </>
          ) : null}

          <Button title="Share report" icon="share-social" onPress={openShare} style={{ marginTop: space.sm }} />
        </>
      )}
      <ShareSheet content={share} onClose={() => setShare(null)} />
    </Screen>
  );
}

/** `wide` takes twice the room (money); the others hold short numbers. */
function Stat({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <View style={[st.stat, wide && { flex: 2 }]}>
      <Text style={st.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      <Text style={st.statLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** The share image: always real amounts (it's meant for someone else). */
function shareContent(trip: Trip, r: TripReport<Txn>, lk: Lookups): ShareContent {
  const sum = r.summary;
  const catName = (key: string | null) => (key ? lk.category.get(key)?.name : null) ?? 'Uncategorised';
  const foreignTotal = trip.currency !== 'MYR' && sum.foreign ? ` · ${formatForeign(sum.foreign, trip.currency)}` : '';
  const paidIn = r.currencies.some((c) => c.code !== 'MYR')
    ? [
        {
          title: 'Paid in',
          lines: r.currencies.map((c) => ({
            name: c.code === 'MYR' ? 'Ringgit' : currencyInfo(c.code).name,
            sub: c.code === 'MYR' ? records(c.count) : `${formatForeign(c.foreign, c.code)} · ${records(c.count)}`,
            amount: c.rm,
          })),
        },
      ]
    : [];
  return {
    title: trip.name,
    subtitle: `${longDate(trip.start_date)} – ${longDate(trip.end_date)} · ${tripLength(trip)} days`,
    headline: `Total ${formatMoney(sum.rm)}${foreignTotal}`,
    lines: r.byCategory.map((c) => ({ name: catName(c.key), sub: `${shareLabel(c.share)} · ${records(c.count)}`, amount: c.rm })),
    sections: [
      {
        title: 'Biggest expenses',
        lines: r.biggest.map((x) => ({
          name: x.merchant || catName(x.category_id),
          sub: [shortDate(x.date), x.merchant ? catName(x.category_id) : null, x.orig_currency && x.orig_amount != null ? formatForeign(x.orig_amount, x.orig_currency) : null]
            .filter(Boolean)
            .join(' · '),
          amount: x.amount,
        })),
      },
      ...paidIn,
    ],
    footer: [
      `${formatMoney(sum.perDay)} per ${r.outside.count ? 'trip day' : 'day'}`,
      r.outside.count ? `${formatMoney(r.outside.rm)} on other dates` : null,
      sum.budgetUsed !== null ? `${Math.round(sum.budgetUsed * 100)}% of the ${formatMoney(trip.budget!)} budget` : null]
      .filter(Boolean)
      .join(' · '),
  };
}

const st = themedSheet(() =>
  StyleSheet.create({
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    name: { fontSize: 17, fontWeight: '800', color: colors.text, marginBottom: 2 },
    amounts: { flexDirection: 'row', alignItems: 'baseline', gap: space.md, marginTop: space.sm, flexWrap: 'wrap' },
    total: { fontSize: 30, fontWeight: '800', color: colors.text },
    foreign: { fontSize: 17, color: colors.sub, fontVariant: ['tabular-nums'] },
    stats: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
    stat: { flex: 1, minWidth: 0, backgroundColor: colors.keyBg, borderRadius: radius.md, paddingVertical: space.sm, paddingHorizontal: space.md },
    statValue: { fontSize: 16, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] },
    statLabel: { fontSize: 12, color: colors.sub, marginTop: 2 },
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginLeft: space.xs },
    donut: { alignItems: 'center', marginBottom: space.md },
    donutBig: { fontSize: 22, fontWeight: '800', color: colors.text },
    donutSub: { fontSize: 12, color: colors.sub },
    catRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
    dot: { width: 12, height: 12, borderRadius: 6 },
    rowTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
    rowAmount: { fontSize: 15, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
    pct: { fontSize: 12, color: colors.sub, fontVariant: ['tabular-nums'], marginTop: 1 },
    small: { fontSize: 12 },
    dayRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 },
    dayLabel: { width: 96 },
    dayNum: { fontSize: 13, fontWeight: '700', color: colors.text },
    dayDate: { fontSize: 12, color: colors.sub },
    track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.segment, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
    dayAmount: { minWidth: 84, textAlign: 'right', fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
    dayNotes: { marginTop: space.sm, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, gap: 2 },
    curRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
    curBadge: { minWidth: 44, height: 32, paddingHorizontal: 6, borderRadius: radius.sm, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
    curCode: { fontSize: 12, fontWeight: '800', color: colors.primary, letterSpacing: 0.4 },
  }),
);
