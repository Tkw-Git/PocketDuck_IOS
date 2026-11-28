// "Who had it?" — pick Everyone, You, or friends for one receipt item. Typing a new name adds a friend.
import React, { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { savePerson, type Person } from '../services/splits';
import { EVERYONE } from '../lib/receiptAssign';
import { ME, type Who } from '../lib/split';
import { formatMoney } from '../lib/money';
import { Button, Icon } from './components';
import { sheetStyles } from './DateSheet';
import { useKeyboardHeight } from './keyboard';
import { colors, radius, space, themedSheet } from './theme';

export function PeoplePickerSheet({
  visible,
  title,
  amount,
  people,
  value,
  onChange,
  onAddPerson,
  onClose,
}: {
  visible: boolean;
  title: string;
  amount: number; // sen
  people: Person[];
  value: Who[];
  onChange: (v: Who[]) => void;
  onAddPerson: (p: Person) => void;
  onClose: () => void;
}) {
  const db = useSQLiteContext();
  // The app is edge-to-edge, so Android doesn't resize for the keyboard: lift the sheet above it ourselves.
  const kb = useKeyboardHeight();
  const { height: winH } = useWindowDimensions();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const shown = query ? people.filter((p) => p.name.toLowerCase().includes(query)) : people;
  const exact = people.some((p) => p.name.toLowerCase() === query);

  // Everyone replaces individual picks; picking a person clears Everyone.
  const toggle = (w: Who) => {
    if (w === EVERYONE) return onChange(value.includes(EVERYONE) ? [] : [EVERYONE]);
    const base = value.filter((x) => x !== EVERYONE);
    onChange(base.includes(w) ? base.filter((x) => x !== w) : [...base, w]);
  };

  const add = async () => {
    try {
      const name = q.trim();
      const id = await savePerson(db, { name });
      const p: Person = { id, name, phone: null, aliases: [] };
      onAddPerson(p);
      onChange([...value.filter((x) => x !== EVERYONE), id]);
      setQ('');
    } catch (e) {
      Alert.alert('Name', (e as Error).message);
    }
  };

  const row = (w: Who, label: string, icon: React.ReactNode) => {
    const on = value.includes(w);
    return (
      <Pressable key={w} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(w)} style={[st.row, on && st.rowOn]}>
        <View style={st.avatar}>{icon}</View>
        <Text style={st.rowText} numberOfLines={1}>
          {label}
        </Text>
        <View style={[st.tick, on && st.tickOn]}>{on ? <Icon name="checkmark" size={16} color="#fff" /> : null}</View>
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1 }}>
        <Pressable style={sheetStyles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[sheetStyles.sheet, { maxHeight: Math.max(240, (winH - kb) * 0.9), marginBottom: kb }]}>
          <View style={sheetStyles.handle} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={st.title} numberOfLines={2}>
                {title}
              </Text>
              <Text style={st.sub}>{formatMoney(amount)}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
              <Icon name="close" size={24} color={colors.sub} />
            </Pressable>
          </View>
          <View style={st.search}>
            <Icon name="search" size={18} color={colors.sub} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search or type a new name" placeholderTextColor={colors.faint} style={st.searchInput} returnKeyType="done" onSubmitEditing={() => query && !exact && add()} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }}>
            {query && !exact ? (
              <Pressable accessibilityRole="button" onPress={add} style={st.row}>
                <View style={[st.avatar, { backgroundColor: colors.primarySoft }]}>
                  <Icon name="person-add-outline" size={18} color={colors.primary} />
                </View>
                <Text style={[st.rowText, { color: colors.primary }]}>Add “{q.trim()}”</Text>
              </Pressable>
            ) : null}
            {!query ? row(EVERYONE, 'Everyone on this bill', <Icon name="people-outline" size={18} color={colors.text} />) : null}
            {!query ? row(ME, 'You', <Icon name="person-outline" size={18} color={colors.text} />) : null}
            {shown.length ? <Text style={st.section}>FRIENDS</Text> : null}
            {shown.map((p) => row(p.id, p.name, <Text style={st.initial}>{p.name.slice(0, 1).toUpperCase()}</Text>))}
          </ScrollView>
          <Button title="Done" icon="checkmark" onPress={onClose} style={{ marginTop: space.md }} />
        </View>
      </View>
    </Modal>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    title: { fontSize: 20, fontWeight: '800', color: colors.text },
    sub: { fontSize: 14, color: colors.sub, marginTop: 2, marginBottom: space.md },
    search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderColor: colors.line, borderRadius: 24, paddingHorizontal: space.md, minHeight: 48, marginBottom: space.md },
    searchInput: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, marginBottom: space.sm, backgroundColor: colors.card },
    rowOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
    initial: { color: colors.primary, fontWeight: '800', fontSize: 15 },
    rowText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text },
    tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
    tickOn: { backgroundColor: colors.primary, borderColor: colors.primary },
    section: { fontSize: 12, fontWeight: '800', color: colors.sub, letterSpacing: 0.6, marginTop: space.sm, marginBottom: space.sm },
  }),
);
