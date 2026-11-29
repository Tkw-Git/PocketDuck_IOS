import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { applyKey, formatKeypad, hasOperator, keypadNumber, MONEY_MAX, resolveKeypad, type KeypadKey } from '../lib/keypad';
import { Icon, Label } from './components';
import { sheetStyles } from './DateSheet';
import { colors, radius, space, themedSheet } from './theme';

/**
 * The app's only number keyboard (Money2Time layout):
 *   7 8 9 [📅 date | ✓]
 *   4 5 6 [⌫]            long-press ⌫ clears
 *   1 2 3 [− ÷]
 *   . 0 = [+ ×]
 * Input is digits, one dot per number and + − × ÷. No comma, at most `decimals` places, capped at `max`.
 */
export function KeypadGrid({
  value,
  onChange,
  decimals = 2,
  max = MONEY_MAX,
  dateLabel,
  onDatePress,
  onDone,
  onReject,
}: {
  value: string;
  onChange: (value: string) => void;
  decimals?: number;
  max?: number;
  /** Shows a date key top-right when given; otherwise top-right is ✓ (onDone). */
  dateLabel?: string;
  onDatePress?: () => void;
  onDone?: () => void;
  onReject?: () => void;
}) {
  // Fast taps can arrive before the parent re-renders with the new value, so each press builds on the
  // latest value this keypad produced, not on the (possibly stale) `value` prop.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const press = (key: KeypadKey) => {
    const r = applyKey(latest.current, key, { decimals, max });
    if (r.rejected) return onReject?.();
    latest.current = r.value;
    onChange(r.value);
  };
  const digit = (k: KeypadKey) => <Key key={k} label={k} onPress={() => press(k)} />;

  return (
    <View style={st.grid}>
      <View style={st.row}>
        {(['7', '8', '9'] as KeypadKey[]).map(digit)}
        {dateLabel && onDatePress ? (
          <Key side icon="calendar-outline" label={dateLabel} onPress={onDatePress} a11y={`Date ${dateLabel}. Change date`} />
        ) : (
          <Key side icon="checkmark" onPress={() => onDone?.()} a11y="Done" />
        )}
      </View>
      <View style={st.row}>
        {(['4', '5', '6'] as KeypadKey[]).map(digit)}
        <Key side icon="backspace-outline" onPress={() => press('back')} onLongPress={() => press('clear')} a11y="Delete. Long-press to clear" />
      </View>
      <View style={st.row}>
        {(['1', '2', '3'] as KeypadKey[]).map(digit)}
        <OpKey a="-" b="÷" onPress={press} />
      </View>
      <View style={st.row}>
        {decimals > 0 ? <Key label="." onPress={() => press('.')} a11y="Decimal point" /> : <View style={[st.key, { opacity: 0 }]} />}
        {digit('0')}
        <Key label="=" onPress={() => press('=')} a11y="Equals" muted />
        <OpKey a="+" b="×" onPress={press} />
      </View>
    </View>
  );
}

/**
 * Font size for the big amount line, worked out from its length. iOS's adjustsFontSizeToFit re-measures the
 * text on every key press and, on the new architecture, can loop: the screen jitters and taps stop landing.
 * A fixed size per length never re-measures. Use with ellipsizeMode="head" (a very long sum drops its start,
 * never the digits just typed) and maxFontSizeMultiplier={1} (system text size must not undo the sizing).
 */
export function amountFontSize(text: string, base: number): number {
  const n = text.length;
  if (n <= 10) return base;
  return Math.max(18, Math.floor((base * 10) / n));
}

/** Horizontal shake used when a key is ignored. */
export function useShake() {
  const [shake] = useState(() => new Animated.Value(0));
  const nudge = () => Animated.sequence([6, -6, 4, -4, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 40, useNativeDriver: true }))).start();
  return { shake, nudge };
}

/** "= RM 18.00" under a sum, so you always see what will be saved. */
export function SumPreview({ value, prefix = 'RM', decimals = 2 }: { value: string; prefix?: string; decimals?: number }) {
  if (!hasOperator(value)) return null;
  const n = keypadNumber(value);
  return (
    <Text style={st.preview}>
      = {prefix ? `${prefix} ` : ''}
      {n.toLocaleString('en-MY', { minimumFractionDigits: Math.min(decimals, 2), maximumFractionDigits: decimals })}
    </Text>
  );
}

type SheetProps = {
  visible: boolean;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  label?: string;
  prefix?: string;
  color?: string;
  decimals?: number;
  max?: number;
};

/** The keypad in a bottom sheet. On close, a sum is worked out so the field only ever holds a plain number. */
export function AmountKeypad({ visible, value, onChange, onClose, label = 'Amount', prefix = 'RM', color = colors.text, decimals = 2, max = MONEY_MAX }: SheetProps) {
  const { shake, nudge } = useShake();
  const close = () => {
    if (hasOperator(value)) onChange(resolveKeypad(value, decimals));
    else if (value.endsWith('.')) onChange(value.slice(0, -1));
    onClose();
  };
  const empty = value === '';
  const shownAmount = `${prefix ? `${prefix} ` : ''}${empty ? (decimals > 0 ? '0.00' : '0') : formatKeypad(value)}`;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <Pressable style={sheetStyles.backdrop} onPress={close} accessibilityLabel="Close keypad" />
      <View style={sheetStyles.sheet}>
        <View style={sheetStyles.handle} />
        <Text style={st.label}>{label}</Text>
        <Animated.View style={{ transform: [{ translateX: shake }] }}>
          <Text
            style={[st.amount, { color: empty ? colors.faint : color, fontSize: amountFontSize(shownAmount, 36) }]}
            numberOfLines={1}
            ellipsizeMode="head"
            maxFontSizeMultiplier={1}
            accessibilityLabel={`${label} ${formatKeypad(value)}`}
          >
            {shownAmount}
          </Text>
        </Animated.View>
        <View style={{ minHeight: 22, marginBottom: space.sm }}>
          <SumPreview value={value} prefix={prefix} decimals={decimals} />
        </View>
        <KeypadGrid value={value} onChange={onChange} decimals={decimals} max={max} onDone={close} onReject={nudge} />
        <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [st.done, { opacity: pressed ? 0.85 : 1 }]}>
          <Icon name="checkmark" size={18} color="#fff" />
          <Text style={st.doneText}>Done</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/**
 * A number field that opens the keypad instead of the phone keyboard. Use it for every number in the app.
 * The value is a plain string ("1250.5"); sums typed on the keypad are worked out when it closes.
 */
export function AmountField({
  label,
  value,
  onChange,
  placeholder,
  prefix = 'RM',
  suffix,
  decimals = 2,
  max = MONEY_MAX,
  autoOpen,
  style,
  big,
  hideLabel,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  max?: number;
  autoOpen?: boolean;
  style?: StyleProp<ViewStyle>;
  big?: boolean;
  /** Keep the label for the keypad title and screen readers but don't draw it above the field. */
  hideLabel?: boolean;
}) {
  const [open, setOpen] = useState(!!autoOpen);
  const shown = value === '' ? null : `${prefix ? `${prefix} ` : ''}${formatKeypad(value)}${suffix ?? ''}`;
  return (
    <View style={[{ marginBottom: space.md }, style]}>
      {label && !hideLabel ? <Label>{label}</Label> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label ?? 'Number'}: ${shown ?? 'empty'}. Tap to change`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [st.field, pressed && { borderColor: colors.primary }]}
      >
        <Text style={[st.fieldText, big && { fontSize: 20, fontWeight: '700' }, !shown && { color: colors.faint }]} numberOfLines={1}>
          {shown ?? placeholder ?? (decimals > 0 ? '0.00' : '0')}
        </Text>
        <Icon name="keypad-outline" size={18} color={colors.faint} />
      </Pressable>
      <AmountKeypad visible={open} value={value} onChange={onChange} onClose={() => setOpen(false)} label={label} prefix={prefix} decimals={decimals} max={max} />
    </View>
  );
}

function Key({ label, icon, onPress, onLongPress, side, muted, a11y }: { label?: string; icon?: string; onPress: () => void; onLongPress?: () => void; side?: boolean; muted?: boolean; a11y?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [st.key, side && st.side, muted && st.muted, pressed && { backgroundColor: side ? colors.keyPressed : colors.segment }]}
    >
      {icon ? <Icon name={icon} size={side && label ? 16 : 22} color={side ? colors.primary : colors.text} /> : null}
      {label ? (
        <Text style={side ? st.sideText : st.keyText} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** One key cell holding two operators side by side, e.g. [− ÷]. */
function OpKey({ a, b, onPress }: { a: '+' | '-'; b: '×' | '÷'; onPress: (k: KeypadKey) => void }) {
  const half = (k: '+' | '-' | '×' | '÷', shown: string, name: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={() => onPress(k)} style={({ pressed }) => [st.half, pressed && { backgroundColor: colors.keyPressed }]}>
      <Text style={st.opText}>{shown}</Text>
    </Pressable>
  );
  return (
    <View style={[st.key, st.side, { flexDirection: 'row', overflow: 'hidden', padding: 0 }]}>
      {half(a, a === '-' ? '−' : '+', a === '-' ? 'Minus' : 'Plus')}
      {half(b, b, b === '÷' ? 'Divide' : 'Times')}
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  label: { fontSize: 12, fontWeight: '600', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.4 },
  amount: { fontSize: 36, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 4 },
  preview: { fontSize: 15, fontWeight: '700', color: colors.primary },
  grid: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  key: { flex: 1, height: 50, borderRadius: radius.md, backgroundColor: colors.keyBg, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  side: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  muted: { backgroundColor: colors.segment },
  half: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 24, fontWeight: '600', color: colors.text },
  opText: { fontSize: 22, fontWeight: '700', color: colors.primary },
  sideText: { fontSize: 12, fontWeight: '700', color: colors.primary, marginTop: 2 },
  done: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 14, marginTop: space.md },
  doneText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12 },
  fieldText: { flex: 1, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'] },
  }),
);
