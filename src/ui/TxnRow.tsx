import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Account, Txn } from '../db/repo';
import type { Lookups } from './hooks';
import { Icon } from './components';
import { bankLogo } from './BankLogo';
import { formatMoney } from '../lib/money';
import { parseISODate } from '../lib/dates';
import { MASK, useAmountsHidden } from './privacy';
import { formatForeign } from '../lib/trips';
import { formatCurrency, isForeign } from '../lib/currency';
import { colors, radius, space, themedSheet } from './theme';
import { cardColor } from '../lib/banks';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/** Small rounded tag with the account name ("Cash", "Maybank"). */
export function AccountTag({ account }: { account?: Account }) {
  if (!account) return null;
  const c = cardColor(account);
  return (
    <View style={[st.tag, { backgroundColor: c + '1A' }]}>
      {bankLogo(account, 12) ?? <Icon name={account.icon || 'wallet-outline'} size={10} color={c} />}
      <Text style={[st.tagText, { color: c }]} numberOfLines={1}>
        {account.name}
      </Text>
    </View>
  );
}

/**
 * One transaction: tinted category icon · title, category and account tag · amount.
 * Expense red with "−", income green with "+", transfer neutral.
 */
export function TxnRow({
  t,
  lk,
  showDate,
  selecting,
  selected,
  onToggle,
  onLongPress,
}: {
  t: Txn;
  lk: Lookups;
  showDate?: boolean;
  /** Selection mode: a tap ticks the row instead of opening it. */
  selecting?: boolean;
  selected?: boolean;
  onToggle?: (id: string) => void;
  /** Long-press starts selection mode (History). */
  onLongPress?: (id: string) => void;
}) {
  const router = useRouter();
  const hidden = useAmountsHidden();
  const cat = t.category_id ? lk.category.get(t.category_id) : null;
  const acc = lk.account.get(t.account_id);
  const to = t.to_account_id ? lk.account.get(t.to_account_id) : undefined;
  // Lend (paid for others in a split) and settle (paid back) move money but are not spending or income.
  const neutralLabel = t.type === 'transfer' ? 'Transfer' : t.type === 'lend' ? 'Paid for others' : t.type === 'settle' ? 'Paid back' : t.type === 'adjust' ? 'Balance adjustment' : null;
  const isTransfer = neutralLabel !== null;
  const title = t.merchant || (neutralLabel ?? cat?.name ?? 'Uncategorised');
  const catLine = neutralLabel ?? cat?.name ?? 'Uncategorised';
  const tint = isTransfer ? colors.transfer : cat?.color || colors.faint;
  const color = t.type === 'income' ? colors.income : isTransfer ? colors.text : colors.expense;
  // A record on an account held in another currency (Cash CNY) shows that currency first, its RM value after.
  const own = !!t.orig_currency && t.orig_amount != null && isForeign(t.currency) && t.currency === t.orig_currency;
  const adjustBy = t.type === 'adjust' ? (own ? t.orig_amount! : t.amount) : 0;
  const sign = t.type === 'income' || adjustBy > 0 ? '+' : t.type === 'expense' || adjustBy < 0 ? '−' : '';
  const main = own ? formatCurrency(Math.abs(t.orig_amount!), t.orig_currency!) : formatMoney(Math.abs(t.amount));
  const amount = hidden ? MASK : `${sign}${main}`;
  // Don't repeat the category when it is already the title (no merchant).
  const foreign = hidden
    ? null
    : own
      ? t.amount
        ? `≈ ${formatMoney(Math.abs(t.amount))}`
        : null
      : t.orig_currency && t.orig_amount != null
        ? formatForeign(t.orig_amount, t.orig_currency)
        : null;
  // A transfer into another currency: what arrived (RM 100 → CNY 150.00).
  const arrived = t.type === 'transfer' && t.to_amount != null && t.to_currency && !hidden ? `→ ${formatCurrency(t.to_amount, t.to_currency)}` : null;
  const sub = [title === catLine ? null : catLine, foreign, arrived, showDate ? t.date : null, t.source !== 'manual' ? t.source : null].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole={selecting ? 'checkbox' : 'button'}
      accessibilityState={selecting ? { checked: !!selected } : undefined}
      accessibilityLabel={`${title}, ${catLine}, ${acc?.name ?? ''}${to ? ` to ${to.name}` : ''}, ${amount}`}
      accessibilityHint={selecting ? undefined : onLongPress ? 'Long-press to select several' : undefined}
      onPress={() => (selecting ? onToggle?.(t.id) : router.push({ pathname: '/txn/[id]', params: { id: t.id } }))}
      onLongPress={onLongPress ? () => onLongPress(t.id) : undefined}
      style={({ pressed }) => [st.row, selected && { backgroundColor: colors.primarySoft }, pressed && !selected && { backgroundColor: colors.pressed }]}
    >
      {selecting ? (
        <View style={[st.check, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
          {selected ? <Icon name="checkmark" size={18} color="#fff" /> : null}
        </View>
      ) : (
        <View style={[st.icon, { backgroundColor: tint + '1F' }]}>
          <Icon name={isTransfer ? 'swap-horizontal' : cat?.icon ?? 'help-circle-outline'} size={18} color={tint} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={st.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={st.sub} numberOfLines={1}>
          {sub}
        </Text>
        <View style={st.tags}>
          <AccountTag account={acc} />
          {to ? (
            <>
              <Icon name="arrow-forward" size={10} color={colors.faint} />
              <AccountTag account={to} />
            </>
          ) : null}
        </View>
      </View>
      <Text style={[st.amount, { color }]}>{amount}</Text>
    </Pressable>
  );
}

/** "NOV 24 · TUE" on the left, the day's "+RM in  −RM out" on the right. */
export function DayHeader({ date, list, onSelectDay, allSelected }: { date: string; list: Txn[]; onSelectDay?: (ids: string[]) => void; allSelected?: boolean }) {
  const hidden = useAmountsHidden();
  const d = parseISODate(date);
  const income = list.reduce((s, t) => s + (t.type === 'income' ? t.amount : 0), 0);
  const expense = list.reduce((s, t) => s + (t.type === 'expense' ? t.amount : 0), 0);
  return (
    <View style={st.dayHead} accessibilityRole="header">
      {onSelectDay ? (
        <Pressable accessibilityRole="button" accessibilityLabel={allSelected ? 'Unselect this day' : 'Select this day'} onPress={() => onSelectDay(list.map((t) => t.id))} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name={allSelected ? 'checkbox' : 'square-outline'} size={16} color={colors.primary} />
          <Text style={[st.dayText, { color: colors.primary }]}>
            {MONTHS[d.getMonth()]} {d.getDate()} · {DAYS[d.getDay()]}
          </Text>
        </Pressable>
      ) : (
        <Text style={st.dayText}>
          {MONTHS[d.getMonth()]} {d.getDate()} · {DAYS[d.getDay()]}
        </Text>
      )}
      <View style={{ flexDirection: 'row', gap: space.md }}>
        {income ? <Text style={[st.dayAmt, { color: colors.income }]}>{hidden ? MASK : `+${formatMoney(income)}`}</Text> : null}
        {expense ? <Text style={[st.dayAmt, { color: colors.expense }]}>{hidden ? MASK : `−${formatMoney(expense)}`}</Text> : null}
      </View>
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.md, borderRadius: radius.md },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  check: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.line, backgroundColor: colors.card },
  title: { fontSize: 15, fontWeight: '700', color: colors.text },
  sub: { fontSize: 12, color: colors.sub },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, maxWidth: 140 },
  tagText: { fontSize: 11, fontWeight: '700' },
  amount: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'], marginLeft: space.sm },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.xs, marginTop: space.md, marginBottom: 6 },
  dayText: { fontSize: 12, fontWeight: '700', color: colors.sub, letterSpacing: 0.4 },
  dayAmt: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  }),
);
