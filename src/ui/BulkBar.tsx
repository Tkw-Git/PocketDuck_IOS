import React, { useEffect, useState } from 'react';
import { Alert, BackHandler, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import { bulkMessage, planBulk, type BulkAction } from '../lib/bulk';
import { formatMoney } from '../lib/money';
import { longDate, today } from '../lib/dates';
import { Icon, Segmented } from './components';
import { CategoryGrid } from './CategoryGrid';
import { DateSheet, sheetStyles } from './DateSheet';
import { AccountSheet } from './sheets';
import { toast } from './toast';
import type { Lookups } from './hooks';
import { useAmountsHidden, MASK } from './privacy';
import { colors, radius, space, themedSheet } from './theme';

/**
 * Bottom bar shown while selecting in History: "3 selected · RM 41.27" with
 * Category / Account / Date / Delete. Android back leaves selection mode.
 */
export function BulkBar({ selected, lk, allSelected, onSelectAll, onExit, onChanged }: { selected: repo.Txn[]; lk: Lookups; allSelected: boolean; onSelectAll: () => void; onExit: () => void; onChanged: () => void }) {
  const db = useSQLiteContext();
  const hidden = useAmountsHidden();
  const [sheet, setSheet] = useState<'category' | 'account' | 'date' | null>(null);
  const firstKind = selected.find((t) => t.type !== 'transfer')?.type === 'income' ? 'income' : 'expense';
  const [kind, setKind] = useState<'expense' | 'income'>(firstKind);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onExit();
      return true;
    });
    return () => sub.remove();
  }, [onExit]);

  const n = selected.length;
  const total = selected.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), 0);

  const apply = async (action: BulkAction, what: string) => {
    setSheet(null);
    const plan = planBulk(selected, action);
    if (plan.ids.length) {
      const patch = action.kind === 'category' ? { category_id: action.categoryId } : action.kind === 'account' ? { account_id: action.accountId } : { date: action.date };
      await repo.bulkUpdateTransactions(db, plan.ids, patch);
      for (const l of plan.learn) await repo.learnMerchant(db, l.key, l.categoryId);
    }
    toast(bulkMessage(plan.ids.length, plan.skipped, what), plan.ids.length ? 'ok' : 'error');
    onChanged();
    onExit();
  };

  const remove = () =>
    Alert.alert(`Delete ${n} transaction${n > 1 ? 's' : ''}?`, 'You can undo this right after.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const ids = selected.map((t) => t.id);
          await repo.deleteTransactions(db, ids);
          onChanged();
          onExit();
          toast(`${ids.length} deleted`, 'ok', {
            label: 'Undo',
            onPress: async () => {
              await repo.restoreTransactions(db, ids);
              toast(`${ids.length} restored`);
              onChanged();
            },
          });
        },
      },
    ]);

  return (
    <>
      <View style={st.bar}>
        <View style={st.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Stop selecting" onPress={onExit} hitSlop={10} style={st.x}>
            <Icon name="close" size={20} color={colors.text} />
          </Pressable>
          <Text style={st.count} numberOfLines={1}>
            {n} selected{n ? ` · ${hidden ? MASK : formatMoney(total, 'MYR', { sign: true })}` : ''}
          </Text>
          <Pressable accessibilityRole="button" onPress={onSelectAll} hitSlop={8}>
            <Text style={st.link}>{allSelected ? 'Clear' : 'Select all'}</Text>
          </Pressable>
        </View>
        <View style={st.actions}>
          <Action icon="pricetag-outline" label="Category" disabled={!n} onPress={() => (setKind(firstKind), setSheet('category'))} />
          <Action icon="wallet-outline" label="Account" disabled={!n} onPress={() => setSheet('account')} />
          <Action icon="calendar-outline" label="Date" disabled={!n} onPress={() => setSheet('date')} />
          <Action icon="trash-outline" label="Delete" danger disabled={!n} onPress={remove} />
        </View>
      </View>

      <Modal visible={sheet === 'category'} animationType="slide" transparent onRequestClose={() => setSheet(null)}>
        <Pressable style={sheetStyles.backdrop} onPress={() => setSheet(null)} accessibilityLabel="Close" />
        <View style={[sheetStyles.sheet, { maxHeight: '80%' }]}>
          <View style={sheetStyles.handle} />
          <Text style={st.sheetTitle}>Set category for {n}</Text>
          <Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />
          <ScrollView>
            <CategoryGrid
              categories={lk.categories}
              kind={kind}
              value={null}
              onChange={(id) => {
                if (!id) return;
                apply({ kind: 'category', categoryId: id, categoryKind: kind }, `moved to ${lk.category.get(id)?.name ?? 'category'}`);
              }}
            />
          </ScrollView>
          <Text style={st.hint}>Only {kind === 'income' ? 'income' : 'expenses'} change. PocketDuck also remembers these shops for next time.</Text>
        </View>
      </Modal>
      <AccountSheet
        visible={sheet === 'account'}
        title={`Move ${n} to account`}
        accounts={lk.accounts}
        value={null}
        onPick={(id) => apply({ kind: 'account', accountId: id }, `moved to ${lk.account.get(id)?.name ?? 'account'}`)}
        onClose={() => setSheet(null)}
      />
      <DateSheet
        visible={sheet === 'date'}
        date={selected[0]?.date ?? today()}
        time={null}
        noTime
        onPickDate={(d) => apply({ kind: 'date', date: d }, `moved to ${longDate(d)}`)}
        onChangeTime={() => {}}
        onClose={() => setSheet(null)}
      />
    </>
  );
}

function Action({ icon, label, onPress, danger, disabled }: { icon: string; label: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  const c = danger ? colors.danger : colors.primary;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [st.action, { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={20} color={c} />
      <Text style={[st.actionText, { color: c }]}>{label}</Text>
    </Pressable>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  bar: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    bottom: space.md,
    backgroundColor: colors.card,
    borderRadius: radius.lg + 4,
    padding: space.md,
    gap: space.sm,
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  x: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
  count: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text },
  link: { color: colors.primary, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: space.sm },
  action: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 8, borderRadius: radius.md, backgroundColor: colors.keyBg },
  actionText: { fontSize: 12, fontWeight: '700' },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: space.md },
  hint: { fontSize: 12, color: colors.sub, marginTop: space.sm },
  }),
);
