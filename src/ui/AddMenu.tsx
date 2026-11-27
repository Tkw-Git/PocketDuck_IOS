import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import { parseQuickAdd, type QuickDraft } from '../lib/quickadd';
import { formatMoney } from '../lib/money';
import { shortDate, today } from '../lib/dates';
import { Icon } from './components';
import { sheetStyles } from './DateSheet';
import { useKeyboardHeight } from './keyboard';
import { colors, radius, space, themedSheet } from './theme';

type Entry = { key: string; label: string; icon: string; tint: () => string; go: (r: ReturnType<typeof useRouter>) => void };

const ENTRIES: Entry[] = [
  { key: 'expense', label: 'Expense', icon: 'remove-circle-outline', tint: () => colors.expense, go: (r) => r.push({ pathname: '/txn/[id]', params: { id: 'new', type: 'expense' } }) },
  { key: 'income', label: 'Income', icon: 'add-circle-outline', tint: () => colors.income, go: (r) => r.push({ pathname: '/txn/[id]', params: { id: 'new', type: 'income' } }) },
  { key: 'transfer', label: 'Transfer', icon: 'swap-horizontal', tint: () => colors.transfer, go: (r) => r.push({ pathname: '/txn/[id]', params: { id: 'new', type: 'transfer' } }) },
  { key: 'scan', label: 'Scan receipt', icon: 'scan-outline', tint: () => '#E8833A', go: (r) => r.push('/scan') },
];

/**
 * The raised + in the centre of the tab bar. Tap opens the "Add a record" sheet;
 * long-press goes straight to a new expense.
 */
export function AddTabButton() {
  const router = useRouter();
  const db = useSQLiteContext();
  const [open, setOpen] = useState(false);
  const kb = useKeyboardHeight();
  const [text, setText] = useState('');
  const [ctx, setCtx] = useState<{ categories: repo.Category[]; memory: Map<string, string> } | null>(null);
  const pick = (e: Entry) => {
    setOpen(false);
    e.go(router);
  };
  const show = async () => {
    setText('');
    setOpen(true);
    const [categories, memory] = await Promise.all([repo.listCategories(db), repo.merchantMemory(db)]);
    setCtx({ categories, memory });
  };
  const draft: QuickDraft | null = ctx && text.trim() ? parseQuickAdd(text, { ...ctx, today: today() }) : null;
  const catName = draft?.categoryId ? ctx?.categories.find((c) => c.id === draft.categoryId)?.name : null;
  const useDraft = () => {
    if (!draft) return;
    setOpen(false);
    router.push({
      pathname: '/txn/[id]',
      params: { id: 'new', type: draft.type, amount: String(draft.amount), merchant: draft.merchant, categoryId: draft.categoryId ?? '', date: draft.date },
    });
  };

  return (
    <View style={st.slot}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add a record"
        accessibilityHint="Long-press to add an expense straight away"
        onPress={show}
        onLongPress={() => ENTRIES[0].go(router)}
        style={({ pressed }) => [st.plus, pressed && { transform: [{ scale: 0.94 }] }]}
      >
        <Icon name="add" size={32} color="#fff" />
      </Pressable>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <Pressable style={sheetStyles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View style={[sheetStyles.sheet, kb ? { paddingBottom: space.xl + kb } : null]}>
          <View style={sheetStyles.handle} />
          <View style={st.head}>
            <Text style={st.title}>Add a record</Text>
            <Pressable accessibilityLabel="Close" onPress={() => setOpen(false)} hitSlop={10} style={st.close}>
              <Icon name="close" size={20} color={colors.sub} />
            </Pressable>
          </View>
          <View style={st.quick}>
            <Icon name="create-outline" size={18} color={colors.faint} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder='Try "lunch 12.50" or "grab 15"'
              placeholderTextColor={colors.faint}
              returnKeyType="go"
              onSubmitEditing={useDraft}
              autoCorrect={false}
              style={st.quickInput}
              accessibilityLabel="Quick add. Type what and how much"
            />
            {draft ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Use this" onPress={useDraft} style={st.go}>
                <Icon name="arrow-forward" size={18} color="#fff" />
              </Pressable>
            ) : null}
          </View>
          {text.trim() ? (
            <Text style={[st.preview, !draft && { color: colors.faint }]} numberOfLines={2}>
              {draft
                ? `${draft.type === 'income' ? 'Income' : 'Expense'} ${formatMoney(draft.amount)}${draft.merchant ? ` · ${draft.merchant}` : ''} · ${catName ? `${catName}${draft.categoryFrom === 'memory' ? ' (from before)' : ''}` : 'no category'} · ${draft.date === today() ? 'Today' : shortDate(draft.date)}`
                : 'Add an amount, e.g. "lunch 12.50"'}
            </Text>
          ) : null}
          <View style={st.grid}>
            {ENTRIES.map((e) => (
              <Pressable
                key={e.key}
                accessibilityRole="button"
                onPress={() => pick(e)}
                style={({ pressed }) => [st.tile, { backgroundColor: e.tint() + '14', borderColor: e.tint() + '33' }, pressed && { opacity: 0.8 }]}
              >
                <View style={[st.tileIcon, { backgroundColor: e.tint() + '22' }]}>
                  <Icon name={e.icon} size={22} color={e.tint()} />
                </View>
                <Text style={st.tileText}>{e.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  slot: { flex: 1, alignItems: 'center', justifyContent: 'flex-start' },
  plus: {
    width: 58,
    height: 58,
    borderRadius: 29,
    marginTop: -18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: colors.card,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingLeft: 12, paddingRight: 4, backgroundColor: colors.bg },
  quickInput: { flex: 1, fontSize: 16, color: colors.text, paddingVertical: 12 },
  go: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  preview: { fontSize: 13, color: colors.primary, fontWeight: '700', marginTop: 6 },
  tile: { width: '47%', flexGrow: 1, borderRadius: radius.lg, borderWidth: 1, padding: space.lg, gap: space.md, minHeight: 104 },
  tileIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontSize: 15, fontWeight: '700', color: colors.text },
  }),
);
