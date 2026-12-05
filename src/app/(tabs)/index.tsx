import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import * as repo from '../../db/repo';
import { budgetOverview } from '../../services/budgets';
import { computeNetWorth } from '../../services/networth';
import { addDays, addMonths, daysBetween, daysInMonth, dayLabel, monthLabel, monthOf, today } from '../../lib/dates';
import { listRecurring, type Recurring } from '../../services/recurring';
import { QuickActions } from '../../ui/QuickActions';
import { formatMoney } from '../../lib/money';
import { isThisMonth as isCurrentMonth, monthPeriod, periodBounds, periodLabel, shiftPeriod, type Period } from '../../lib/period';
import { PeriodSheet } from '../../ui/PeriodSheet';
import type { Pace } from '../../lib/budget';
import { Banner, Button, Card, Empty, Icon, ListRow, Money, Screen } from '../../ui/components';
import { ScanStatus } from '../../ui/ScanStatus';
import { listTrips, tripTransactions } from '../../services/trips';
import { listGoals } from '../../services/goals';
import { summariseTrip, tripOn, tripStatus } from '../../lib/trips';
import { pickHomeGoal } from '../../lib/goals';
import { Donut, Legend, PaceBar, type Slice } from '../../ui/charts';
import { loadLookups, useFocusData, type Lookups } from '../../ui/hooks';
import { MASK, useHideAmounts } from '../../ui/privacy';
import { colors, radius, space, themedSheet, type } from '../../ui/theme';

export default function Home() {
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const [period, setPeriod] = useState<Period>(() => monthPeriod(monthOf(today())));
  const [pickPeriod, setPickPeriod] = useState(false);
  const [hidden, toggleHidden] = useHideAmounts();
  const [showChart, setShowChart] = useState(fontScale < 1.3);
  const { data, error, reload } = useFocusData(
    async (db) => {
      const { from, to } = periodBounds(period);
      const prev = period.kind === 'month' ? previousMonthSpan(period.month, today()) : null;
      const [lk, totals, spend, budgets, pending, nw, debts, trips, goals, recurring, prevTotals] = await Promise.all([
        loadLookups(db),
        repo.periodTotals(db, from, to),
        repo.categorySpendBetween(db, from, to),
        // Budgets are monthly, so they only show when a whole month is chosen.
        period.kind === 'month' ? budgetOverview(db, period.month) : Promise.resolve(null),
        repo.pendingCount(db),
        computeNetWorth(db),
        repo.openDebtTotals(db),
        listTrips(db),
        listGoals(db),
        listRecurring(db),
        prev ? repo.periodTotals(db, prev.from, prev.to) : Promise.resolve(null),
      ]);
      // Repeating records due in the next two weeks (paused and ended ones left out).
      const soon = addDays(today(), 14);
      const upcoming = recurring
        .filter((r) => !r.paused && r.next_date <= soon && (!r.end_date || r.next_date <= r.end_date))
        .sort((a, b) => a.next_date.localeCompare(b.next_date))
        .slice(0, 4);
      const compare = prev && prevTotals ? { ...prev, expense: prevTotals.expense } : null;
      // Only while a trip is on, and only the goal closest to its date: Home stays short.
      const t = tripOn(trips, today());
      const trip = t ? { trip: t, status: tripStatus(t, today()), sum: summariseTrip(t, await tripTransactions(db, t.id, trips), today()) } : null;
      return { lk, totals, spend, budgets, pending, nw, debts, trip, goal: pickHomeGoal(goals), upcoming, compare };
    },
    [period],
  );
  if (!data) {
    return (
      <Screen>
        {error ? (
          <Card>
            <Empty icon="alert-circle-outline" text="Couldn't load this month. Your records are safe on this phone." action={<Button title="Try again" icon="refresh" onPress={reload} />} />
          </Card>
        ) : (
          <View style={st.loading} accessibilityRole="progressbar" accessibilityLabel="Loading">
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }
  const { lk, totals, spend, budgets, pending, nw, debts, trip, goal, upcoming, compare } = data;
  const t = today();
  const isThisMonth = isCurrentMonth(period, t);
  const label = periodLabel(period, t);

  // Top 3 categories + "Other": four legend rows at most, so Home stays short.
  const slices: Slice[] = spend.slice(0, 3).map((r) => {
    const c = r.category_id ? lk.category.get(r.category_id) : null;
    return { key: r.category_id ?? 'none', value: r.total, color: c?.color ?? colors.muted, label: c?.name ?? 'Uncategorised' };
  });
  const rest = spend.slice(3).reduce((sum, r) => sum + r.total, 0);
  if (rest) slices.push({ key: 'rest', value: rest, color: colors.muted, label: 'Other' });

  return (
    <Screen>
      <ScanStatus />
      {pending ? <Banner text={`${pending} waiting in the Review queue`} onPress={() => router.push('/review')} /> : null}

      {/* ‹ November 2026 ▾ › : arrows step the period, the title opens the period sheet */}
      <View style={st.monthRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={period.kind === 'month' ? 'Previous month' : 'Previous period'} onPress={() => setPeriod(shiftPeriod(period, -1))} style={st.arrow}>
          <Icon name="chevron-back" size={22} color={colors.sub} />
        </Pressable>
        <View style={st.monthMid}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Showing ${label}. Change month or dates`}
            onPress={() => setPickPeriod(true)}
            android_ripple={{ color: colors.keyPressed, borderless: false }}
            style={st.monthTap}
          >
            <Text style={st.monthText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
            <Icon name="chevron-down" size={18} color={colors.sub} />
          </Pressable>
          {!isThisMonth ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back to this month" onPress={() => setPeriod(monthPeriod(monthOf(t)))} hitSlop={8} style={st.backTap}>
              <Text style={st.backToNow}>Back to this month</Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={period.kind === 'month' ? 'Next month' : 'Next period'} onPress={() => setPeriod(shiftPeriod(period, 1))} style={st.arrow}>
          <Icon name="chevron-forward" size={22} color={colors.sub} />
        </Pressable>
      </View>
      <PeriodSheet visible={pickPeriod} value={period} onChange={setPeriod} onClose={() => setPickPeriod(false)} />

      {/* Income − Expense = Balance, set out like a statement. The 👁 hides every amount in the app. */}
      <Summary income={totals.income} expense={totals.expense} compare={compare} hidden={hidden} onEye={toggleHidden} />

      {/* Shortcuts: add, scan, split, review, goals, trips, budgets, repeating */}
      <QuickActions pending={pending} />

      {/* Net worth, and the budget: how much is left and whether the month is on pace */}
      <View style={st.status}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Net worth ${hidden ? 'hidden' : formatMoney(nw.net)}. Open net worth`}
          onPress={() => router.push('/networth')}
          android_ripple={{ color: colors.keyPressed }}
          style={st.statusRow}
        >
          <Text style={st.statusLabel}>Net worth</Text>
          <Text style={st.statusValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{hidden ? MASK : formatMoney(nw.net)}</Text>
          <Icon name="chevron-forward" size={18} color={colors.sub} />
        </Pressable>
        {budgets ? (
          <>
            <View style={st.divider} />
            <BudgetRow pace={budgets.total} isThisMonth={isThisMonth} hidden={hidden} onPress={() => router.push('/budgets')} />
          </>
        ) : null}
        {([['Owed to you', debts.owedToMe, colors.income], ['You owe', debts.iOwe, colors.expense]] as const)
          .filter(([, cents]) => cents > 0)
          .map(([label, cents, color]) => (
            <React.Fragment key={label}>
              <View style={st.divider} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${label} ${hidden ? 'hidden' : formatMoney(cents)}. Open split and debts`}
                onPress={() => router.push('/people')}
                android_ripple={{ color: colors.keyPressed }}
                style={st.statusRow}
              >
                <Text style={st.statusLabel}>{label}</Text>
                <Text style={[st.statusValue, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{hidden ? MASK : formatMoney(cents)}</Text>
                <Icon name="chevron-forward" size={18} color={colors.sub} />
              </Pressable>
            </React.Fragment>
          ))}
        {trip ? (
          <>
            <View style={st.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${trip.trip.name}, ${trip.status.label}, ${hidden ? 'amount hidden' : formatMoney(trip.sum.rm)} spent. Open trip`}
              onPress={() => router.push({ pathname: '/trip/[id]', params: { id: trip.trip.id } })}
              android_ripple={{ color: colors.keyPressed }}
              style={st.statusRow}
            >
              <Icon name="airplane-outline" size={18} color={colors.primary} />
              <Text style={[st.statusLabel, { flex: 1 }]} numberOfLines={1}>{trip.trip.name} · {trip.status.label.toLowerCase()}</Text>
              <Text style={st.statusValue} numberOfLines={1}>{hidden ? MASK : formatMoney(trip.sum.rm)}</Text>
              <Icon name="chevron-forward" size={18} color={colors.sub} />
            </Pressable>
          </>
        ) : null}
        {goal ? (
          <>
            <View style={st.divider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Goal ${goal.name}, ${Math.round(goal.progress.pct * 100)} percent. Open goal`}
              onPress={() => router.push({ pathname: '/goal/[id]', params: { id: goal.id } })}
              android_ripple={{ color: colors.keyPressed }}
              style={st.statusRow}
            >
              <Icon name="flag-outline" size={18} color={colors.primary} />
              <Text style={[st.statusLabel, { flex: 1 }]} numberOfLines={1}>{goal.name}</Text>
              <Text style={st.statusValue} numberOfLines={1}>{Math.round(goal.progress.pct * 100)}% · {hidden ? MASK : formatMoney(goal.progress.saved)}</Text>
              <Icon name="chevron-forward" size={18} color={colors.sub} />
            </Pressable>
          </>
        ) : null}
      </View>

      {/* Repeating bills and salary due in the next two weeks */}
      {upcoming.length ? <ComingUp items={upcoming} lk={lk} hidden={hidden} onOpen={() => router.push('/recurring')} /> : null}

      {/* Where it went (collapsible) */}
      {slices.length ? (
        <Card style={{ paddingVertical: space.xs }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Where it went" accessibilityState={{ expanded: showChart }} onPress={() => setShowChart((v) => !v)} style={st.chartHead}>
            <Text style={st.chartTitle}>Where it went</Text>
            <Icon name={showChart ? 'chevron-up' : 'chevron-down'} size={20} color={colors.sub} />
          </Pressable>
          {showChart ? (
            <View style={st.chartBody}>
              <Donut data={slices} size={110} thickness={18} />
              <View style={{ flex: 1 }}>
                <Legend data={slices} format={(v) => (hidden ? '••••' : formatMoney(v, 'MYR', { compact: true }))} />
              </View>
            </View>
          ) : null}
        </Card>
      ) : null}

      {/* The records themselves live in Activity; Home only shows the summary. */}
      <View style={{ height: space.xl }} />
    </Screen>
  );
}

type Compare = { expense: number; label: string; sameDay: boolean };

/** Last month up to the same day (for this month), or all of last month (for a past month). None for future months. */
function previousMonthSpan(month: string, todayISO: string): { from: string; to: string; label: string; sameDay: boolean } | null {
  const current = monthOf(todayISO);
  if (month > current) return null;
  const prev = addMonths(month, -1);
  const sameDay = month === current;
  const last = daysInMonth(prev);
  const day = sameDay ? Math.min(Number(todayISO.slice(8, 10)), last) : last;
  return { from: `${prev}-01`, to: `${prev}-${String(day).padStart(2, '0')}`, label: monthLabel(prev), sameDay };
}

/** "Spent RM 120.00 less than last month by this day", with a down/up arrow. Null when last month had no spending. */
function compareLine(expense: number, c: Compare | null, hidden: boolean): { text: string; icon: string; color: string } | null {
  if (!c || c.expense <= 0) return null;
  const diff = expense - c.expense;
  const than = c.sameDay ? 'last month by this day' : c.label;
  if (diff === 0) return { text: `Same spending as ${than}`, icon: 'remove', color: colors.sub };
  const amt = hidden ? MASK : formatMoney(Math.abs(diff));
  return diff < 0
    ? { text: `Spent ${amt} less than ${than}`, icon: 'trending-down', color: colors.income }
    : { text: `Spent ${amt} more than ${than}`, icon: 'trending-up', color: colors.expense };
}

/** Income and expense lines, a rule, then what is left: the period read as a short statement. */
function Summary({ income, expense, compare, hidden, onEye }: { income: number; expense: number; compare: Compare | null; hidden: boolean; onEye: () => void }) {
  const balance = income - expense;
  const say = (v: number) => (hidden ? 'hidden' : formatMoney(v));
  const cmp = compareLine(expense, compare, hidden);
  return (
    <View style={st.summary}>
      {([['Income', income, 'arrow-down', colors.income], ['Expense', -expense, 'arrow-up', colors.expense]] as const).map(([name, cents, icon, color]) => (
        <View key={name} style={st.line} accessible accessibilityLabel={`${name} ${say(Math.abs(cents))}`}>
          <Icon name={icon} size={16} color={color} />
          <Text style={st.lineLabel}>{name}</Text>
          <Money cents={cents} sign colored fit style={st.lineAmt} />
        </View>
      ))}
      <View style={st.rule} />
      <View style={st.balanceRow}>
        <View style={st.balanceHead}>
          <Text style={st.balanceLabel} accessibilityLabel={`Balance ${say(balance)}`}>Balance</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show all amounts' : 'Hide all amounts'} onPress={onEye} style={st.eye}>
            <Icon name={hidden ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.sub} />
          </Pressable>
        </View>
        <Money cents={balance} sign colored fit style={st.balanceAmt} />
      </View>
      {cmp ? (
        <View style={st.compare} accessible accessibilityLabel={cmp.text.replace(MASK, 'an amount')}>
          <Icon name={cmp.icon} size={16} color={cmp.color} />
          <Text style={st.compareText}>{cmp.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Repeating records due soon: what gets added, when, and how much. */
function ComingUp({ items, lk, hidden, onOpen }: { items: Recurring[]; lk: Lookups; hidden: boolean; onOpen: () => void }) {
  const t = today();
  const when = (d: string) => {
    const n = daysBetween(t, d);
    return n < 0 ? 'Due now' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `${dayLabel(d)} · in ${n} days`;
  };
  return (
    <Card style={{ paddingVertical: space.xs }}>
      <View style={st.sectionHead}>
        <Text style={st.chartTitle}>Coming up</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="See all repeating records" onPress={onOpen} hitSlop={8} style={st.seeAll}>
          <Text style={st.seeAllText}>See all</Text>
        </Pressable>
      </View>
      {items.map((r) => {
        const cat = r.category_id ? lk.category.get(r.category_id) : undefined;
        const income = r.type === 'income';
        return (
          <ListRow
            key={r.id}
            icon={cat?.icon || (income ? 'arrow-down' : 'repeat')}
            iconColor={cat?.color || (income ? colors.income : colors.muted)}
            title={r.merchant || cat?.name || (income ? 'Income' : 'Expense')}
            subtitle={`${when(r.next_date)} · ${r.auto ? 'adds by itself' : 'asks first'}`}
            right={
              <Text style={[st.statusValue, { color: income ? colors.income : colors.expense }]}>
                {hidden ? MASK : `${income ? '+' : '−'}${formatMoney(r.amount)}`}
              </Text>
            }
            onPress={onOpen}
          />
        );
      })}
    </Card>
  );
}

/** Budget line under Net worth: status word, pace bar, and what is left. With no budget it is a plain call to set one. */
function BudgetRow({ pace, isThisMonth, hidden, onPress }: { pace: Pace | null; isThisMonth: boolean; hidden: boolean; onPress: () => void }) {
  if (!pace) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Set a monthly budget" onPress={onPress} android_ripple={{ color: colors.keyPressed }} style={st.statusRow}>
        <Icon name="pie-chart-outline" size={18} color={colors.primary} />
        <Text style={[st.statusLabel, { color: colors.primary, fontWeight: '700' }]}>Set a monthly budget</Text>
        <Icon name="chevron-forward" size={18} color={colors.primary} />
      </Pressable>
    );
  }
  const money = (v: number) => (hidden ? MASK : formatMoney(v));
  // Amber text on white fails contrast, so warning text uses the darker warnText.
  const tone = pace.status === 'over_budget' ? colors.danger : pace.status === 'over_pace' ? colors.warnText : colors.primary;
  const head =
    pace.status === 'over_budget' ? 'Over budget' : !isThisMonth ? 'Within budget' : pace.status === 'over_pace' ? 'Spending fast' : pace.status === 'on_pace' ? 'On pace' : 'Under pace';
  const detail =
    pace.status === 'over_budget'
      ? `${money(-pace.remaining)} over your ${money(pace.budget)} budget`
      : [`${money(pace.remaining)} left`, ...(isThisMonth && pace.daysLeft > 0 ? [`${money(pace.perDayLeft)}/day`, `${pace.daysLeft} day${pace.daysLeft > 1 ? 's' : ''} left`] : [])].join(' · ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Budget. ${head}. ${detail}`} onPress={onPress} android_ripple={{ color: colors.keyPressed }} style={st.budgetRow}>
      <View style={st.budgetHead}>
        <Text style={[st.budgetStatus, { color: tone }]}>{head}</Text>
        <Icon name="chevron-forward" size={18} color={colors.sub} />
      </View>
      <PaceBar ratio={pace.ratio} expected={pace.expectedRatio} color={tone} />
      <Text style={st.caption}>{detail}</Text>
    </Pressable>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    loading: { paddingTop: 96, alignItems: 'center' },
    monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
    arrow: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
    monthMid: { flex: 1, alignItems: 'center', marginHorizontal: space.sm },
    monthTap: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, borderRadius: radius.md, maxWidth: '100%' },
    monthText: { ...type.title, color: colors.text, textAlign: 'center', flexShrink: 1 },
    backTap: { marginTop: -6, paddingBottom: 2 },
    backToNow: { ...type.caption, color: colors.primary, fontWeight: '700', textAlign: 'center' },
    summary: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm, marginBottom: space.md },
    line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
    lineLabel: { ...type.body, color: colors.sub },
    lineAmt: { ...type.bodyStrong, fontSize: 16, flex: 1, textAlign: 'right' },
    rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginTop: space.sm },
    balanceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    balanceHead: { flexDirection: 'row', alignItems: 'center' },
    balanceLabel: { ...type.bodyStrong, fontSize: 15, color: colors.text },
    eye: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
    balanceAmt: { ...type.amount, fontSize: 28, flex: 1, textAlign: 'right' },
    status: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, overflow: 'hidden', marginBottom: space.md },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.lg, paddingVertical: space.sm },
    statusLabel: { ...type.body, color: colors.sub, flex: 1 },
    statusValue: { ...type.bodyStrong, color: colors.text, fontVariant: ['tabular-nums'] },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
    budgetRow: { minHeight: 48, paddingHorizontal: space.lg, paddingVertical: space.sm },
    budgetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    budgetStatus: { ...type.bodyStrong },
    caption: { ...type.caption, color: colors.sub },
    chartHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
    chartTitle: { ...type.bodyStrong, fontSize: 15, color: colors.text },
    chartBody: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingTop: space.xs, paddingBottom: space.md },
    compare: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: space.xs },
    compareText: { ...type.caption, color: colors.sub, flex: 1 },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
    seeAll: { minHeight: 48, justifyContent: 'center', paddingLeft: space.md },
    seeAllText: { ...type.bodyStrong, color: colors.primary },
  }),
);
