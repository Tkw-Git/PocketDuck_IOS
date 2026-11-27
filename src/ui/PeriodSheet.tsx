import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { monthOf, today } from '../lib/dates';
import { monthPeriod, periodBounds, periodLabel, presets, rangePeriod, samePeriod, type Period } from '../lib/period';
import { Button, Chip, Icon } from './components';
import { DateField, sheetStyles } from './DateSheet';
import { colors, radius, space, themedSheet, type } from './theme';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Bottom sheet for Home's period: quick presets, any month of any year, or a From–To range. */
export function PeriodSheet({ visible, ...props }: SheetProps & { visible: boolean }) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={props.onClose}>
      {/* Mounted per opening, so it always starts from what Home is showing. */}
      {visible ? <PeriodBody {...props} /> : null}
    </Modal>
  );
}

type SheetProps = { value: Period; onChange: (p: Period) => void; onClose: () => void };

function PeriodBody({ value, onChange, onClose }: SheetProps) {
  const t = today();
  const bounds = periodBounds(value);
  const [year, setYear] = useState(Number(bounds.from.slice(0, 4)));
  const [from, setFrom] = useState(bounds.from);
  const [to, setTo] = useState(bounds.to);

  const pick = (p: Period) => {
    onChange(p);
    onClose();
  };
  const thisMonth = monthOf(t);
  const rangeChanged = !samePeriod(rangePeriod(from, to), rangePeriod(bounds.from, bounds.to)) || value.kind === 'month';

  return (
    <>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityLabel="Close period picker" />
      <View style={st.sheet}>
        <View style={st.handle} />
        <View style={st.head}>
          <View style={{ flex: 1 }}>
            <Text style={st.title}>Show</Text>
            <Text style={st.sub} numberOfLines={1}>{periodLabel(value, t)}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={st.close}>
            <View style={st.closeDot}>
              <Icon name="close" size={20} color={colors.sub} />
            </View>
          </Pressable>
        </View>

        <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          <View style={st.chips}>
            {presets(t).map((p) => (
              <Chip key={p.key} label={p.label} selected={samePeriod(p.period, value)} onPress={() => pick(p.period)} />
            ))}
          </View>

          <View style={st.section}>
            <View style={st.yearRow}>
              <Text style={st.sectionTitle}>Month</Text>
              <View style={st.yearPicker}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Previous year, ${year - 1}`} onPress={() => setYear((y) => y - 1)} style={st.arrow}>
                  <Icon name="chevron-back" size={20} color={colors.sub} />
                </Pressable>
                <Text style={st.year} accessibilityLiveRegion="polite">{year}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Next year, ${year + 1}`} onPress={() => setYear((y) => y + 1)} style={st.arrow}>
                  <Icon name="chevron-forward" size={20} color={colors.sub} />
                </Pressable>
              </View>
            </View>
            <View style={st.grid}>
              {MONTH_NAMES.map((n, i) => {
                const m = `${year}-${String(i + 1).padStart(2, '0')}`;
                const on = value.kind === 'month' && value.month === m;
                const now = m === thisMonth;
                const future = m > thisMonth;
                return (
                  <Pressable
                    key={n}
                    accessibilityRole="button"
                    accessibilityLabel={`${MONTH_FULL[i]} ${year}${now ? ', this month' : ''}`}
                    accessibilityState={{ selected: on }}
                    onPress={() => pick(monthPeriod(m))}
                    style={st.cell}
                  >
                    {({ pressed }) => (
                      <View style={[st.cellFill, pressed && { backgroundColor: colors.keyPressed }, now && !on && st.cellNow, on && st.cellOn]}>
                        <Text style={[st.cellText, future && !on && { color: colors.sub }, on && st.cellTextOn]}>{n}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={st.section}>
            <Text style={[st.sectionTitle, { marginBottom: space.sm }]}>Date range</Text>
            <DateField label="From" value={from} onChange={(d) => { setFrom(d); if (d > to) setTo(d); }} />
            <DateField label="To" value={to} onChange={(d) => { setTo(d); if (d < from) setFrom(d); }} />
            <Button title="Show this range" icon="calendar-outline" disabled={!rangeChanged} onPress={() => pick(rangePeriod(from, to))} />
          </View>
        </ScrollView>
      </View>
    </>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    ...sheetStyles,
    sheet: { ...sheetStyles.sheet, maxHeight: '90%' },
    head: { flexDirection: 'row', alignItems: 'center', marginBottom: space.sm },
    title: { ...type.title, color: colors.text },
    sub: { ...type.body, color: colors.sub, marginTop: 2 },
    close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
    closeDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressed },
    chips: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: space.xs },
    section: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: space.md, marginTop: space.sm, paddingBottom: space.sm },
    sectionTitle: { ...type.bodyStrong, fontSize: 15, color: colors.text },
    yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    yearPicker: { flexDirection: 'row', alignItems: 'center' },
    year: { ...type.bodyStrong, fontSize: 15, color: colors.text, minWidth: 48, textAlign: 'center', fontVariant: ['tabular-nums'] },
    arrow: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
    cell: { width: '25%', padding: 3 },
    cellFill: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.keyBg },
    cellNow: { borderColor: colors.primary },
    cellOn: { backgroundColor: colors.primary },
    cellText: { ...type.body, fontSize: 15, color: colors.text },
    cellTextOn: { color: '#fff', fontWeight: '700' },
  }),
);
