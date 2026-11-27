import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import * as repo from '../../db/repo';
import { addMonths, daysInMonth, monthLabel, monthOf, parseISODate, today } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { Button, Card, Chip, Empty, Field, Icon, Muted, Screen, Segmented } from '../../ui/components';
import { loadLookups, useFocusData } from '../../ui/hooks';
import { DayHeader, TxnRow } from '../../ui/TxnRow';
import { bankLogo } from '../../ui/BankLogo';
import { BulkBar } from '../../ui/BulkBar';
import { colors, space, type as typography } from '../../ui/theme';
import { cardColor } from '../../lib/banks';

const HOLD_TIP_KEY = 'history_hold_tip_dismissed';

export default function Transactions() {
  const [month, setMonth] = useState(monthOf(today()));
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [search, setSearch] = useState('');
  const [type, setType] = useState<repo.TxnType | undefined>();
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [accountId, setAccountId] = useState<string | undefined>();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  // Search box and filter panel stay hidden until their buttons are tapped.
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  // Bulk select: null = normal; a Set = selection mode (started by long-pressing a row).
  const [sel, setSel] = useState<Set<string> | null>(null);
  const exitSelect = useCallback(() => setSel(null), []);

  // One-time tip: hold a record to select and edit. Gone for good once dismissed or after the first hold.
  const db = useSQLiteContext();
  const [holdTip, setHoldTip] = useState(false);
  useEffect(() => {
    repo.getSetting(db, HOLD_TIP_KEY).then((v) => setHoldTip(v !== '1')).catch(() => undefined);
  }, [db]);
  const dismissTip = useCallback(() => {
    setHoldTip(false);
    repo.setSetting(db, HOLD_TIP_KEY, '1').catch(() => undefined);
  }, [db]);
  const startSelect = (id: string) => {
    if (holdTip) dismissTip();
    setSel(new Set([id]));
  };
  const toggle = (id: string) => setSel((cur) => { const n = new Set(cur ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleDay = (ids: string[]) => setSel((cur) => { const n = new Set(cur ?? []); const all = ids.every((i) => n.has(i)); ids.forEach((i) => (all ? n.delete(i) : n.add(i))); return n; });
  const { data, error, reload } = useFocusData(
    async (db) => {
      const [lk, txns, daily] = await Promise.all([
        loadLookups(db),
        repo.listTransactions(db, { month: search ? undefined : month, search: search || undefined, type, categoryId, accountId, limit: search ? 300 : undefined }),
        repo.dailyTotals(db, month),
      ]);
      return { lk, txns, daily };
    },
    [month, search, type, categoryId, accountId],
  );

  const shown = useMemo(() => (data ? (selectedDay ? data.txns.filter((t) => t.date === selectedDay) : data.txns) : []), [data, selectedDay]);
  const groups = useMemo(() => {
    const m = new Map<string, repo.Txn[]>();
    for (const t of shown) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m.entries()];
  }, [shown]);

  if (!data) return <Screen>{error ? <Empty icon="alert-circle-outline" text="Activity couldn't load." action={<Button title="Try again" icon="refresh" onPress={reload} />} /> : <ActivityIndicator color={colors.primary} accessibilityLabel="Loading Activity" />}</Screen>;
  const { lk } = data;
  // Expense categories first (they are used far more often), income after.
  const topCats = lk.categories
    .filter((c) => !c.parent_id && (type === 'income' ? c.kind === 'income' : type === 'expense' ? c.kind === 'expense' : true))
    .sort((a, b) => Number(a.kind === 'income') - Number(b.kind === 'income'));
  // Sub-category row for the selected parent (or the parent of the selected sub-category).
  const selCat = categoryId ? lk.category.get(categoryId) : undefined;
  const parentId = selCat ? (selCat.parent_id ?? selCat.id) : undefined;
  const subCats = parentId ? lk.categories.filter((c) => c.parent_id === parentId) : [];
  const accounts = lk.accounts.filter((a) => !a.archived || a.id === accountId);
  const filtered = !!(type || categoryId || accountId);
  const filterCount = Number(!!type) + Number(!!categoryId) + Number(!!accountId);
  const clearFilters = () => {
    setType(undefined);
    setCategoryId(undefined);
    setAccountId(undefined);
  };

  const selectedTxns = sel ? shown.filter((t) => sel.has(t.id)) : [];
  const allSelected = !!sel && shown.length > 0 && shown.every((t) => sel.has(t.id));

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => (setMonth(addMonths(month, -1)), setSelectedDay(null))} style={{ width: space.xl * 2, height: space.xl * 2, justifyContent: 'center' }}>
          <Icon name="chevron-back" color={colors.primary} />
        </Pressable>
        <Text style={[typography.title, { color: colors.text }]}>{monthLabel(month)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => (setMonth(addMonths(month, 1)), setSelectedDay(null))} style={{ width: space.xl * 2, height: space.xl * 2, alignItems: 'flex-end', justifyContent: 'center' }}>
          <Icon name="chevron-forward" color={colors.primary} />
        </Pressable>
      </View>

      {/* One tidy row: List / Calendar, then Search and Filter buttons. The search box and filter rows open only when asked. */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Segmented
            value={view}
            onChange={(v) => (setView(v), setSelectedDay(null))}
            options={[
              { value: 'list', label: 'List' },
              { value: 'calendar', label: 'Calendar' },
            ]}
          />
        </View>
        <ToolButton
          icon={searchOpen ? 'close' : 'search'}
          active={searchOpen || !!search}
          label={searchOpen ? 'Close search' : 'Search transactions'}
          onPress={() => {
            if (searchOpen) {
              setSearch('');
              setSearchOpen(false);
            } else {
              setView('list');
              setSearchOpen(true);
            }
          }}
        />
        <ToolButton
          icon="options-outline"
          active={filterOpen || filterCount > 0}
          badge={filterCount}
          label={`Filters${filterCount ? `, ${filterCount} on` : ''}. ${filterOpen ? 'Hide' : 'Show'}`}
          onPress={() => {
            setView('list');
            setFilterOpen((o) => !o);
          }}
        />
      </View>

      {view === 'list' && searchOpen ? (
        <Field
          value={search}
          onChangeText={setSearch}
          placeholder="Search shop, category, note or amount"
          accessibilityLabel="Search transactions by merchant, category, account, note or amount"
          autoCapitalize="none"
          autoFocus
          returnKeyType="search"
        />
      ) : null}

      {view === 'list' && filterOpen ? (
        <Card style={{ paddingBottom: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm }}>
            <Text style={[typography.bodyStrong, { color: colors.text }]}>Filters</Text>
            {filtered ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear all filters" onPress={clearFilters} hitSlop={8}>
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>Clear all</Text>
              </Pressable>
            ) : null}
          </View>
          <Muted style={{ fontSize: 12, marginBottom: 4 }}>Type</Muted>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Chip label="All" selected={!type} onPress={() => setType(undefined)} />
            <Chip label="Expenses" selected={type === 'expense'} onPress={() => setType(type === 'expense' ? undefined : 'expense')} />
            <Chip label="Income" selected={type === 'income'} onPress={() => setType(type === 'income' ? undefined : 'income')} />
            <Chip label="Transfers" selected={type === 'transfer'} onPress={() => setType(type === 'transfer' ? undefined : 'transfer')} />
          </ScrollView>
          <Muted style={{ fontSize: 12, marginBottom: 4 }}>Category</Muted>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Chip label="All" selected={!categoryId} onPress={() => setCategoryId(undefined)} />
            {topCats.map((c) => (
              <Chip key={c.id} label={c.name} icon={c.icon} color={c.color} selected={parentId === c.id} onPress={() => setCategoryId(parentId === c.id ? undefined : c.id)} />
            ))}
          </ScrollView>
          {subCats.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <Chip label={`All ${lk.category.get(parentId!)?.name ?? ''}`} selected={categoryId === parentId} onPress={() => setCategoryId(parentId)} />
              {subCats.map((c) => (
                <Chip key={c.id} label={c.name} icon={c.icon} color={c.color} selected={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? parentId : c.id)} />
              ))}
            </ScrollView>
          ) : null}
          <Muted style={{ fontSize: 12, marginBottom: 4 }}>Account</Muted>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Chip label="All accounts" icon="wallet" selected={!accountId} onPress={() => setAccountId(undefined)} />
            {accounts.map((a) => (
              <Chip key={a.id} label={a.name} icon={a.icon} leading={bankLogo(a, 16)} color={cardColor(a)} selected={accountId === a.id} onPress={() => setAccountId(accountId === a.id ? undefined : a.id)} />
            ))}
          </ScrollView>
        </Card>
      ) : null}

      {/* Filters stay visible as small chips when the panel is closed, so it's clear the list is filtered. */}
      {view === 'list' && !filterOpen && filterCount > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs }}>
          {type ? <ActiveFilter label={type === 'expense' ? 'Expenses' : type === 'income' ? 'Income' : 'Transfers'} onRemove={() => setType(undefined)} /> : null}
          {selCat ? <ActiveFilter label={selCat.name} color={selCat.color} onRemove={() => setCategoryId(undefined)} /> : null}
          {accountId ? <ActiveFilter label={lk.account.get(accountId)?.name ?? 'Account'} onRemove={() => setAccountId(undefined)} /> : null}
        </View>
      ) : null}

      {view === 'calendar' ? (
        <Calendar month={month} daily={data.daily} selected={selectedDay} onSelect={(d) => setSelectedDay(d === selectedDay ? null : d)} />
      ) : null}

      {groups.length === 0 ? (
        <Empty icon="receipt-outline" text={search || filtered ? 'No matching transactions.' : 'No transactions this month. Tap + to add one.'} action={search || filtered ? <Button title="Clear search and filters" kind="secondary" onPress={() => { setSearch(''); setSearchOpen(false); clearFilters(); }} /> : undefined} />
      ) : (
        <>
        {holdTip && !sel ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: space.sm, paddingLeft: space.md, paddingRight: space.xs, marginTop: space.sm }} accessibilityRole="text">
            <Icon name="hand-left-outline" size={18} color={colors.primary} />
            <Text style={{ flex: 1, color: colors.primary, fontSize: 13 }}>
              Tip: tap a record to open it, or <Text style={{ fontWeight: '800' }}>hold</Text> it to select and edit several at once.
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss tip" onPress={dismissTip} hitSlop={8} style={{ padding: space.sm }}>
              <Icon name="close" size={18} color={colors.primary} />
            </Pressable>
          </View>
        ) : null}
        {groups.map(([date, list]) => (
          <View key={date}>
            <DayHeader date={date} list={list} onSelectDay={sel ? toggleDay : undefined} allSelected={!!sel && list.every((t) => sel.has(t.id))} />
            <Card style={{ paddingVertical: 4, paddingHorizontal: 4, marginBottom: 0 }}>
              {list.map((t) => (
                <TxnRow key={t.id} t={t} lk={lk} showDate={!!search} selecting={!!sel} selected={!!sel?.has(t.id)} onToggle={toggle} onLongPress={startSelect} />
              ))}
            </Card>
          </View>
        ))}
        </>
      )}
      <View style={{ height: space.xl }} />
      {sel ? <View style={{ height: 130 }} /> : null}
    </Screen>
    {sel ? (
      <BulkBar
        selected={selectedTxns}
        lk={lk}
        allSelected={allSelected}
        onSelectAll={() => setSel(allSelected ? new Set() : new Set(shown.map((t) => t.id)))}
        onExit={exitSelect}
        onChanged={reload}
      />
    ) : null}
    </View>
  );
}

/** Square icon button beside List / Calendar. A small count shows how many filters are on. */
function ToolButton({ icon, label, active, badge, onPress }: { icon: string; label: string; active?: boolean; badge?: number; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={{
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? colors.primarySoft : colors.segment,
        borderWidth: 1,
        borderColor: active ? colors.primary : 'transparent',
      }}
    >
      <Icon name={icon} size={19} color={active ? colors.primary : colors.sub} />
      {badge ? (
        <View style={{ position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** A filter that is on, shown while the panel is closed. Tap to remove it. */
function ActiveFilter({ label, color, onRemove }: { label: string; color?: string; onRemove: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Remove filter ${label}`}
      onPress={onRemove}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 10, paddingRight: 6, paddingVertical: 5, borderRadius: 999, backgroundColor: color ?? colors.primary, marginRight: 6, marginBottom: 6, maxWidth: 200 }}
    >
      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{label}</Text>
      <Icon name="close" size={14} color="#fff" />
    </Pressable>
  );
}

function Calendar({ month, daily, selected, onSelect }: { month: string; daily: { date: string; income: number; expense: number }[]; selected: string | null; onSelect: (d: string) => void }) {
  const byDate = new Map(daily.map((d) => [d.date, d]));
  const max = Math.max(1, ...daily.map((d) => d.expense));
  const first = parseISODate(`${month}-01`).getDay(); // 0 = Sunday
  const lead = (first + 6) % 7; // Monday-first grid
  const dim = daysInMonth(month);
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const t = today();
  return (
    <Card>
      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', color: colors.faint, fontSize: 12, marginBottom: 6 }}>
            {d}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={{ flex: 1, aspectRatio: 0.9 }} />;
            const v = byDate.get(d);
            const heat = v ? Math.min(1, v.expense / max) : 0;
            return (
              <Pressable
                key={i}
                onPress={() => onSelect(d)}
                style={{
                  flex: 1,
                  aspectRatio: 0.9,
                  margin: 2,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: heat ? `rgba(194,65,45,${0.08 + heat * 0.42})` : colors.keyBg,
                  borderWidth: selected === d ? 2 : d === t ? 1 : 0,
                  borderColor: selected === d ? colors.text : colors.primary,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{Number(d.slice(8))}</Text>
                {v?.expense ? <Text style={{ fontSize: 9, color: colors.text }}>{formatMoney(v.expense, 'MYR', { compact: true }).replace('RM ', '')}</Text> : null}
                {v?.income ? <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: colors.income, marginTop: 1 }} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <Muted style={{ marginTop: space.sm, fontSize: 11 }}>Darker = more spent. Green dot = income. Tap a day to see its transactions.</Muted>
    </Card>
  );
}
