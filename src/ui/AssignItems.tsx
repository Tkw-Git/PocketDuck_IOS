// "Assign the items": the receipt's items as rows you can edit, delete, and give to people.
import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import type { Person } from '../services/splits';
import { EVERYONE, type AssignItem } from '../lib/receiptAssign';
import { ME, type Who } from '../lib/split';
import { formatMoney, parseAmount } from '../lib/money';
import { Icon, Muted } from './components';
import { PeoplePickerSheet } from './PeoplePickerSheet';
import { colors, radius, space, themedSheet } from './theme';

export function AssignItems({
  items,
  onItems,
  picks,
  onPicks,
  people,
  onAddPerson,
  extras,
  keepPhoto,
  onKeepPhoto,
  warning,
}: {
  items: AssignItem[];
  onItems: (v: AssignItem[]) => void;
  picks: Record<string, Who[]>;
  onPicks: (v: Record<string, Who[]>) => void;
  people: Person[];
  onAddPerson: (p: Person) => void;
  /** Subtotal / service / SST / discount lines, already in sen. */
  extras: { label: string; amount: number }[];
  keepPhoto: boolean;
  onKeepPhoto: (v: boolean) => void;
  warning: string | null;
}) {
  const [picking, setPicking] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const names: Record<Who, string> = { [ME]: 'You', [EVERYONE]: 'Everyone', ...Object.fromEntries(people.map((p) => [p.id, p.name])) };
  const current = items.find((i) => i.id === picking);

  const patch = (id: string, v: Partial<AssignItem>) => onItems(items.map((i) => (i.id === id ? { ...i, ...v } : i)));
  const remove = (id: string) => {
    onItems(items.filter((i) => i.id !== id));
    const { [id]: _drop, ...rest } = picks;
    onPicks(rest);
  };
  const addItem = () => {
    const id = `m${Date.now()}`;
    onItems([...items, { id, name: 'New item', qty: 1, amount: 0 }]);
    setEditing(id);
  };
  const unpick = (id: string, w: Who) => onPicks({ ...picks, [id]: (picks[id] ?? []).filter((x) => x !== w) });

  return (
    <View>
      <View style={st.bubbleRow}>
        <View style={st.mascot}>
          <Icon name="sparkles" size={20} color={colors.primary} />
        </View>
        <View style={st.bubble}>
          <Text style={st.bubbleText}>
            I read <Text style={{ fontWeight: '800' }}>{items.length} item{items.length === 1 ? '' : 's'}</Text>. Save it as yours, or tap + under each item to add who had it.
          </Text>
        </View>
      </View>

      <View style={st.keepRow}>
        <View style={{ flex: 1 }}>
          <Text style={st.keepTitle}>Keep this receipt photo</Text>
          <Muted style={{ fontSize: 12 }}>View it later from the transaction</Muted>
        </View>
        <Switch value={keepPhoto} onValueChange={onKeepPhoto} trackColor={{ true: colors.primary }} accessibilityLabel="Keep this receipt photo" />
      </View>

      <View style={st.headRow}>
        <Text style={st.headText}>What they ordered</Text>
        <Pressable accessibilityRole="button" onPress={addItem} style={st.addItem}>
          <Icon name="add" size={16} color={colors.primary} />
          <Text style={st.addItemText}>Add item</Text>
        </Pressable>
      </View>

      <View style={st.list}>
        {items.map((it, idx) => {
          const who = picks[it.id] ?? [];
          const isEditing = editing === it.id;
          return (
            <View key={it.id} style={[st.item, idx === items.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={st.itemTop}>
                {isEditing ? (
                  <TextInput
                    value={it.name}
                    onChangeText={(t) => patch(it.id, { name: t })}
                    onBlur={() => setEditing(null)}
                    autoFocus
                    selectTextOnFocus
                    style={[st.itemName, st.input]}
                    accessibilityLabel="Item name"
                  />
                ) : (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${it.name}`} onPress={() => setEditing(it.id)} style={st.nameBtn}>
                    <Text style={st.itemName} numberOfLines={2}>
                      {it.qty > 1 ? `${it.qty} × ` : ''}
                      {it.name}
                    </Text>
                    <Icon name="pencil-outline" size={14} color={colors.sub} />
                  </Pressable>
                )}
                <View style={st.amountBox}>
                  <Text style={st.rm}>RM</Text>
                  <TextInput
                    defaultValue={(it.amount / 100).toFixed(2)}
                    keyboardType="decimal-pad"
                    onEndEditing={(e) => patch(it.id, { amount: parseAmount(e.nativeEvent.text) ?? 0 })}
                    style={st.amount}
                    accessibilityLabel={`Price of ${it.name}`}
                  />
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${it.name}`} onPress={() => remove(it.id)} hitSlop={8} style={{ padding: 4 }}>
                  <Icon name="trash-outline" size={18} color={colors.sub} />
                </Pressable>
              </View>
              <View style={st.chips}>
                {who.map((w) => (
                  <View key={w} style={st.chip}>
                    <Icon name={w === EVERYONE ? 'people-outline' : 'person-outline'} size={13} color={colors.primary} />
                    <Text style={st.chipText}>{names[w] ?? 'Friend'}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${names[w] ?? 'person'}`} onPress={() => unpick(it.id, w)} hitSlop={8}>
                      <Icon name="close" size={14} color={colors.primary} />
                    </Pressable>
                  </View>
                ))}
                <Pressable accessibilityRole="button" accessibilityLabel={`Who had ${it.name}?`} onPress={() => setPicking(it.id)} style={[st.who, who.length ? st.whoSmall : null]}>
                  <Icon name="add" size={15} color={colors.sub} />
                  {who.length ? null : <Text style={st.whoText}>Who had it?</Text>}
                </Pressable>
              </View>
            </View>
          );
        })}
        {extras.map((x) => (
          <View key={x.label} style={st.extra}>
            <Muted>{x.label}</Muted>
            <Muted>{formatMoney(x.amount)}</Muted>
          </View>
        ))}
      </View>
      {warning ? <Text style={st.warn}>{warning}</Text> : null}

      <PeoplePickerSheet
        visible={!!current}
        title={current?.name ?? ''}
        amount={current?.amount ?? 0}
        people={people}
        value={current ? picks[current.id] ?? [] : []}
        onChange={(v) => current && onPicks({ ...picks, [current.id]: v })}
        onAddPerson={onAddPerson}
        onClose={() => setPicking(null)}
      />
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    bubbleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
    mascot: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
    bubble: { flex: 1, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.md, borderWidth: 1, borderColor: colors.line },
    bubbleText: { color: colors.text, fontSize: 15, lineHeight: 21 },
    keepRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.md, borderWidth: 1, borderColor: colors.line, marginBottom: space.md },
    keepTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
    headText: { fontSize: 14, color: colors.sub },
    addItem: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, minHeight: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
    addItemText: { color: colors.primary, fontWeight: '700' },
    list: { backgroundColor: colors.card, borderRadius: radius.lg + 4, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.md, marginBottom: space.sm },
    item: { paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    itemTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    nameBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    itemName: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: colors.text },
    input: { flex: 1, borderBottomWidth: 1, borderBottomColor: colors.primary, paddingVertical: 2 },
    amountBox: { flexDirection: 'row', alignItems: 'center' },
    rm: { color: colors.text, fontWeight: '700', fontSize: 15, marginRight: 4 },
    amount: { minWidth: 64, textAlign: 'right', color: colors.text, fontWeight: '800', fontSize: 15, paddingVertical: 2, fontVariant: ['tabular-nums'] },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 32, borderRadius: 16, backgroundColor: colors.primarySoft },
    chipText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
    who: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, minHeight: 32, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line },
    whoSmall: { paddingHorizontal: 8, width: 36, justifyContent: 'center' },
    whoText: { color: colors.sub, fontWeight: '600', fontSize: 13 },
    extra: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
    warn: { color: colors.warnText, fontSize: 13, marginBottom: space.sm },
  }),
);
