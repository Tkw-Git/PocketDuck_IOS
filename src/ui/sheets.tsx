import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Account } from '../db/repo';
import { Icon } from './components';
import { bankLogo } from './BankLogo';
import { sheetStyles } from './DateSheet';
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

/** Pick one account from a list. With nothing to pick, says so and offers `onAdd` (Add account) instead of an empty sheet. */
export function AccountSheet({ visible, title = 'Account', accounts, value, exclude, onPick, onClose, onAdd }: { visible: boolean; title?: string; accounts: Account[]; value: string | null; exclude?: string | null; onPick: (id: string) => void; onClose: () => void; onAdd?: () => void }) {
  const list = accounts.filter((a) => !a.archived && a.id !== exclude);
  const hasOthers = accounts.some((a) => !a.archived);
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
          {list.length === 0 ? (
            <Text style={st.empty}>{hasOthers ? 'No other account to pick. Add another account first.' : 'No accounts yet. Add one first.'}</Text>
          ) : null}
          {onAdd ? (
            <Pressable accessibilityRole="button" onPress={() => (onClose(), onAdd())} style={st.row}>
              <View style={[st.icon, { backgroundColor: colors.primarySoft }]}>
                <Icon name="add" size={18} color={colors.primary} />
              </View>
              <Text style={[st.rowText, { color: colors.primary }]}>Add account</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * Which trip a record counts toward. `value`: null = by date (shows `auto`), a trip id = picked by hand,
 * `noTrip` = kept off every trip.
 */
export function TripSheet({ visible, trips, value, auto, noTrip, onPick, onClose }: { visible: boolean; trips: { id: string; name: string; start_date: string; end_date: string }[]; value: string | null; auto: string | null; noTrip: string; onPick: (v: string | null) => void; onClose: () => void }) {
  const row = (key: string, v: string | null, icon: string, title: string, sub?: string) => {
    const on = v === value;
    return (
      <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => (onPick(v), onClose())} style={[st.row, on && { backgroundColor: colors.primarySoft }]}>
        <View style={[st.icon, { backgroundColor: colors.primarySoft }]}>
          <Icon name={icon} size={18} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={st.rowText}>{title}</Text>
          {sub ? <Text style={st.sub}>{sub}</Text> : null}
        </View>
        {on ? <Icon name="checkmark" size={18} color={colors.primary} /> : null}
      </Pressable>
    );
  };
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={sheetStyles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[sheetStyles.sheet, { maxHeight: '70%' }]}>
        <View style={sheetStyles.handle} />
        <SheetHead title="Trip" onClose={onClose} />
        <ScrollView>
          {row('auto', null, 'calendar-outline', 'By date', auto ? `Now: ${auto}` : 'No trip on this date')}
          {trips.map((t) => row(t.id, t.id, 'airplane-outline', t.name, `${t.start_date} – ${t.end_date}`))}
          {row('none', noTrip, 'close-circle-outline', 'Not on a trip')}
        </ScrollView>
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
  sub: { fontSize: 12, color: colors.sub, marginTop: 1 },
  empty: { fontSize: 14, color: colors.sub, paddingVertical: space.md, paddingHorizontal: space.sm },
  curTag: { fontSize: 12, fontWeight: '700', color: colors.sub, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: colors.segment, marginRight: 6 },
  }),
);
