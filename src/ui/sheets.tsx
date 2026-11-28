import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import type { Account } from '../db/repo';
import * as repo from '../db/repo';
import { Icon } from './components';
import { bankLogo } from './BankLogo';
import { sheetStyles } from './DateSheet';
import { useKeyboardHeight } from './keyboard';
import { colors, radius, space, themedSheet } from './theme';
import { cardColor } from '../lib/banks';

function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={st.head}>
      <Text style={st.title}>{title}</Text>
      <Pressable accessibilityLabel="Close" onPress={onClose} hitSlop={10} style={st.close}>
        <Icon name="close" size={20} color={colors.sub} />
      </Pressable>
    </View>
  );
}

/** Pick one account from a list. */
export function AccountSheet({ visible, title = 'Account', accounts, value, exclude, onPick, onClose }: { visible: boolean; title?: string; accounts: Account[]; value: string | null; exclude?: string | null; onPick: (id: string) => void; onClose: () => void }) {
  const list = accounts.filter((a) => !a.archived && a.id !== exclude);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={sheetStyles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[sheetStyles.sheet, { maxHeight: '70%' }]}>
        <View style={sheetStyles.handle} />
        <SheetHead title={title} onClose={onClose} />
        <ScrollView>
          {list.map((a) => {
            const on = a.id === value;
            return (
              <Pressable key={a.id} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => (onPick(a.id), onClose())} style={[st.row, on && { backgroundColor: colors.primarySoft }]}>
                <View style={[st.icon, { backgroundColor: cardColor(a) + '1F' }]}>
                  {bankLogo(a) ?? <Icon name={a.icon || 'wallet-outline'} size={18} color={cardColor(a)} />}
                </View>
                <Text style={st.rowText}>{a.name}</Text>
                {a.currency && a.currency !== 'MYR' ? <Text style={st.curTag}>{a.currency}</Text> : null}
                {on ? <Icon name="checkmark" size={18} color={colors.primary} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Type a merchant / payer with suggestions from past transactions. */
export function MerchantSheet({ visible, label, value, placeholder, onChange, onClose }: { visible: boolean; label: string; value: string; placeholder: string; onChange: (v: string) => void; onClose: () => void }) {
  const db = useSQLiteContext();
  const [text, setText] = useState(value);
  const [suggest, setSuggest] = useState<string[]>([]);
  const kb = useKeyboardHeight();

  useEffect(() => {
    let live = true;
    repo.recentMerchants(db, text.trim(), 8).then((r) => {
      if (live) setSuggest(r.map((x) => x.merchant).filter((m) => m.toLowerCase() !== text.trim().toLowerCase()));
    });
    return () => {
      live = false;
    };
  }, [db, text]);

  const done = (v = text) => {
    onChange(v.trim());
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => done()} onShow={() => setText(value)}>
      <Pressable style={sheetStyles.backdrop} onPress={() => done()} accessibilityLabel="Close" />
      <View style={[sheetStyles.sheet, kb ? { paddingBottom: space.xl + kb } : null]}>
        <View style={sheetStyles.handle} />
        <SheetHead title={label} onClose={() => done()} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={colors.faint}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => done()}
          style={st.input}
        />
        {suggest.length ? (
          <View style={st.chips}>
            {suggest.map((m) => (
              <Pressable key={m} onPress={() => done(m)} style={st.chip}>
                <Text style={st.chipText} numberOfLines={1}>{m}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.sm, borderRadius: radius.md },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  curTag: { fontSize: 12, fontWeight: '700', color: colors.sub, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: colors.segment, marginRight: 6 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text, backgroundColor: colors.card },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space.md },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.line, maxWidth: 220 },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
  }),
);
