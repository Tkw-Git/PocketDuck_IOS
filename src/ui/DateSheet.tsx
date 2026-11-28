import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { addDays, addMonths, longDate, monthGrid, monthLabel, monthOf, today, weekdayShort } from '../lib/dates';
import { Icon } from './components';
import { colors, radius, space, themedSheet } from './theme';

const STRIP_DAYS = 10; // days each side of today in the quick strip
const STRIP_W = 64;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

type Props = {
  date: string;
  time: string | null;
  /** Called when a day is tapped. The sheet closes after it. */
  onPickDate: (date: string) => void;
  /** Called when the time changes (null = no time). The sheet stays open. */
  onChangeTime: (time: string | null) => void;
  onClose: () => void;
  /** Hide the time row (account dates, asset values…). */
  noTime?: boolean;
};

/** The body of the date picker: quick day strip, month calendar, optional time. Used in DateSheet and the keypad. */
export function DatePanel({ date, time, onPickDate, onChangeTime, onClose, noTime }: Props) {
  const t = today();
  const [month, setMonth] = useState(monthOf(date));
  const [pickMonth, setPickMonth] = useState(false);
  const [editTime, setEditTime] = useState(false);
  const strip = useMemo(() => Array.from({ length: STRIP_DAYS * 2 + 1 }, (_, i) => addDays(t, i - STRIP_DAYS)), [t]);
  const stripRef = useRef<ScrollViewInstance>(null);
  const weeks = useMemo(() => {
    const g = monthGrid(month);
    return Array.from({ length: g.length / 7 }, (_, i) => g.slice(i * 7, i * 7 + 7));
  }, [month]);
  const year = Number(month.slice(0, 4));

  useEffect(() => {
    // Start the strip with the chosen day (or today) a little left of centre.
    const idx = Math.max(0, strip.indexOf(strip.includes(date) ? date : t) - 2);
    const id = setTimeout(() => stripRef.current?.scrollTo({ x: idx * STRIP_W, animated: false }), 0);
    return () => clearTimeout(id);
  }, [strip, date, t]);

  const [hh, mm] = (time ?? '').split(':');
  const setTime = (h: string, m: string) => onChangeTime(`${h}:${m}`);

  return (
    <View>
      <View style={st.head}>
        <View>
          <Text style={st.title}>Date</Text>
          <Text style={st.sub}>{longDate(date)}{date > t ? ' · future' : ''}</Text>
        </View>
        <Pressable accessibilityLabel="Close" onPress={onClose} hitSlop={10} style={st.close}>
          <Icon name="close" size={20} color={colors.sub} />
        </Pressable>
      </View>

      <ScrollView ref={stripRef} horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.md }}>
        {strip.map((d) => {
          const on = d === date;
          return (
            <Pressable key={d} onPress={() => onPickDate(d)} style={[st.stripDay, on && st.stripOn]}>
              <Text style={[st.stripNum, on && { color: colors.primary }]}>{Number(d.slice(8))}</Text>
              <Text style={[st.stripDow, on && { color: colors.primary }]}>{d === t ? 'TODAY' : weekdayShort(d).toUpperCase()}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={st.monthRow}>
        <Pressable onPress={() => setPickMonth((v) => !v)} style={st.monthBtn} accessibilityLabel="Choose month and year">
          <Text style={st.monthText}>{monthLabel(month)}</Text>
          <Icon name={pickMonth ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text} />
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Pressable accessibilityLabel={pickMonth ? 'Previous year' : 'Previous month'} onPress={() => setMonth(addMonths(month, pickMonth ? -12 : -1))} style={st.arrow}>
            <Icon name="chevron-back" size={18} color={colors.sub} />
          </Pressable>
          <Pressable accessibilityLabel={pickMonth ? 'Next year' : 'Next month'} onPress={() => setMonth(addMonths(month, pickMonth ? 12 : 1))} style={st.arrow}>
            <Icon name="chevron-forward" size={18} color={colors.sub} />
          </Pressable>
        </View>
      </View>

      {pickMonth ? (
        <View style={st.monthGrid}>
          <Text style={[st.sub, { width: '100%', marginBottom: space.sm }]}>{year}</Text>
          {MONTH_NAMES.map((n, i) => {
            const m = `${year}-${String(i + 1).padStart(2, '0')}`;
            const on = m === month;
            return (
              <Pressable key={n} onPress={() => (setMonth(m), setPickMonth(false))} style={[st.monthCell, on && { backgroundColor: colors.primarySoft }]}>
                <Text style={[st.monthCellText, on && { color: colors.primary, fontWeight: '700' }]}>{n}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View>
          <View style={st.week}>
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => (
              <Text key={w} style={st.weekText}>{w}</Text>
            ))}
          </View>
          {/* One row per week, 7 flex:1 cells each. A single wrapping row with 14.28% widths wraps after 6 on
              Android (pixel rounding makes 7 cells overflow), which shifted every date one column left. */}
          {weeks.map((week) => (
            <View key={week[0]} style={st.week}>
              {week.map((d) => {
                const inMonth = monthOf(d) === month;
                const on = d === date;
                const isToday = d === t;
                return (
                  <Pressable key={d} onPress={() => onPickDate(d)} style={st.dayCell} accessibilityLabel={longDate(d)}>
                    <View style={[st.dayDot, isToday && !on && st.todayRing, on && { backgroundColor: colors.primary }]}>
                      <Text style={[st.dayText, !inMonth && { color: colors.faint }, on && { color: '#fff', fontWeight: '700' }]}>{Number(d.slice(8))}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      )}

      {noTime ? null : (
      <View style={st.timeRow}>
        <Icon name="time-outline" size={18} color={colors.sub} />
        <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>
          Time <Text style={{ color: colors.faint, fontWeight: '400' }}>{time ? '' : '(optional)'}</Text>
        </Text>
        {time ? (
          <>
            <Pressable onPress={() => setEditTime((v) => !v)} style={st.timeChip}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>{time}</Text>
            </Pressable>
            <Pressable onPress={() => (onChangeTime(null), setEditTime(false))} hitSlop={8} accessibilityLabel="Remove time">
              <Icon name="close-circle" size={20} color={colors.faint} />
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={() => {
              const d = new Date();
              setTime(String(d.getHours()).padStart(2, '0'), String(Math.floor(d.getMinutes() / 5) * 5).padStart(2, '0'));
              setEditTime(true);
            }}
            style={st.timeChip}
          >
            <Text style={{ color: colors.primary, fontWeight: '700' }}>+ Add time</Text>
          </Pressable>
        )}
      </View>
      )}
      {!noTime && time && editTime ? (
        <View style={{ gap: space.sm }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {HOURS.map((h) => (
              <Pressable key={h} onPress={() => setTime(h, mm || '00')} style={[st.tick, h === hh && st.tickOn]}>
                <Text style={[st.tickText, h === hh && { color: '#fff' }]}>{h}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {MINUTES.map((m) => (
              <Pressable key={m} onPress={() => setTime(hh || '12', m)} style={[st.tick, m === mm && st.tickOn]}>
                <Text style={[st.tickText, m === mm && { color: '#fff' }]}>:{m}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

/** Bottom sheet wrapper around DatePanel. Tapping a day picks it and closes the sheet. */
export function DateSheet({ visible, ...props }: Props & { visible: boolean }) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={props.onClose}>
      <Pressable style={st.backdrop} onPress={props.onClose} accessibilityLabel="Close date picker" />
      <View style={st.sheet}>
        <View style={st.handle} />
        <DatePanel {...props} onPickDate={(d) => (props.onPickDate(d), props.onClose())} />
      </View>
    </Modal>
  );
}

/**
 * A date field that opens the calendar sheet instead of the keyboard. Value is "YYYY-MM-DD", or "" when
 * `optional` and not set (then a ✕ clears it).
 */
export function DateField({ label, value, onChange, optional, placeholder = 'Choose a date' }: { label: string; value: string; onChange: (date: string) => void; optional?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const t = today();
  const shown = value ? `${value === t ? 'Today · ' : ''}${longDate(value)}${value > t ? ' · future' : ''}` : null;
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={st.fieldLabel}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${shown ?? 'not set'}. Tap to change`} onPress={() => setOpen(true)} style={({ pressed }) => [st.field, pressed && { borderColor: colors.primary }]}>
        <Icon name="calendar-outline" size={18} color={value ? colors.primary : colors.faint} />
        <Text style={[st.fieldText, !shown && { color: colors.faint }]} numberOfLines={1}>{shown ?? placeholder}</Text>
        {optional && value ? (
          <Pressable accessibilityLabel={`Clear ${label}`} onPress={() => onChange('')} hitSlop={10}>
            <Icon name="close-circle" size={18} color={colors.faint} />
          </Pressable>
        ) : (
          <Icon name="chevron-down" size={16} color={colors.faint} />
        )}
      </Pressable>
      <DateSheet visible={open} date={value || t} time={null} noTime onPickDate={onChange} onChangeTime={() => {}} onClose={() => setOpen(false)} />
    </View>
  );
}

export const sheetStyles = themedSheet(() =>
  StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: radius.lg + 6, borderTopRightRadius: radius.lg + 6, padding: space.lg, paddingBottom: space.xl },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line, marginBottom: space.md },
  }),
);

const st = themedSheet(() =>
  StyleSheet.create({
  ...sheetStyles,
  fieldLabel: { fontSize: 12, fontWeight: '600', color: colors.sub, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12 },
  fieldText: { flex: 1, fontSize: 16, color: colors.text },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: space.md },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  sub: { fontSize: 13, color: colors.sub, marginTop: 2 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
  stripDay: { width: STRIP_W - 8, marginRight: 8, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: 'center' },
  stripOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  stripNum: { fontSize: 18, fontWeight: '700', color: colors.text },
  stripDow: { fontSize: 10, fontWeight: '700', color: colors.faint, marginTop: 2, letterSpacing: 0.4 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  monthBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  monthText: { fontSize: 15, fontWeight: '700', color: colors.text },
  arrow: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  weekText: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '600', color: colors.faint, paddingVertical: 4 },
  dayCell: { flex: 1, alignItems: 'center', paddingVertical: 3 },
  dayDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  todayRing: { borderWidth: 1.5, borderColor: colors.primary },
  dayText: { fontSize: 14, color: colors.text },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: space.sm },
  monthCell: { width: '25%', paddingVertical: 12, alignItems: 'center', borderRadius: radius.sm },
  monthCellText: { fontSize: 14, color: colors.text },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  timeChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.line },
  tick: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm, backgroundColor: colors.pressed, marginRight: 6 },
  tickOn: { backgroundColor: colors.primary },
  tickText: { fontSize: 14, fontWeight: '600', color: colors.text },
  }),
);
