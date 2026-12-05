import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
  type StyleProp,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space, themedSheet } from './theme';
import { formatMoney } from '../lib/money';
import { MASK, useAmountsHidden } from './privacy';
import { useKeyboardHeight } from './keyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 20, color = colors.text }: { name: string; size?: number; color?: string }) {
  const n = (name in Ionicons.glyphMap ? name : 'ellipse') as IconName;
  return <Ionicons name={n} size={size} color={color} />;
}

/**
 * A padded, scrolling screen. `footer` (Save, Delete) stays fixed at the bottom, outside the scroll, and rides
 * above the keyboard, so it is always in reach without scrolling to the end of a long form.
 */
export function Screen({ children, scroll = true, refreshControl, footer }: { children: React.ReactNode; scroll?: boolean; refreshControl?: React.ReactElement<any>; footer?: React.ReactNode }) {
  const kb = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  if (!scroll) return <View style={[styles.screen, { padding: space.lg }]}>{children}</View>;
  if (footer)
    return (
      <View style={styles.screen}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xl }} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
          {children}
        </ScrollView>
        {/* Never below the gesture bar: a stylus toolbar or floating keyboard reports a tiny keyboard height. */}
        <View style={[styles.footer, { paddingBottom: Math.max(kb ? kb + space.sm : 0, insets.bottom, space.md) }]}>{footer}</View>
      </View>
    );
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 + kb }} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.85 }]}>
        {children}
      </Pressable>
    );
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.titleRow}>
      <Text style={styles.title}>{children}</Text>
      {right}
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function Muted({ children, style }: { children: React.ReactNode; style?: object }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

export function Money({ cents, currency, style, sign, colored, compact, fit }: { cents: number; currency?: string; style?: object; sign?: boolean; colored?: boolean; compact?: boolean; /** One line, shrinking to fit a narrow box (big totals in half-width cards). */ fit?: boolean }) {
  const hidden = useAmountsHidden();
  const color = colored ? (cents > 0 ? colors.income : cents < 0 ? colors.expense : colors.text) : undefined;
  return (
    <Text
      style={[{ color: colors.text, fontVariant: ['tabular-nums'] }, style, color ? { color } : null]}
      {...(fit ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 } : null)}
    >
      {hidden ? MASK : formatMoney(cents, currency, { sign, compact })}
    </Text>
  );
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: string;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.dangerSoft : kind === 'secondary' ? colors.primarySoft : 'transparent';
  const fg = kind === 'primary' ? '#fff' : kind === 'danger' ? colors.danger : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label?: string }) {
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <Label>{label}</Label> : null}
      <TextInput placeholderTextColor={colors.faint} style={[styles.input, style]} {...props} />
    </View>
  );
}

export function Chip({ label, selected, onPress, icon, color, leading }: { label: string; selected?: boolean; onPress?: () => void; icon?: string; color?: string; leading?: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: color ?? colors.primary, borderColor: color ?? colors.primary }]}
    >
      {leading ?? (icon ? <Icon name={icon} size={14} color={selected ? '#fff' : color ?? colors.sub} /> : null)}
      <Text style={[styles.chipText, selected && { color: '#fff' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={styles.segment}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.segmentItem, value === o.value && styles.segmentOn]}>
          <Text style={[styles.segmentText, value === o.value && { color: colors.text, fontWeight: '700' }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function ListRow({
  icon,
  iconColor,
  leading,
  title,
  subtitle,
  right,
  rightSub,
  onPress,
}: {
  icon?: string;
  iconColor?: string;
  leading?: React.ReactNode;
  title: string;
  subtitle?: string | null;
  right?: React.ReactNode;
  rightSub?: React.ReactNode;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.pressed }]}>
      {leading || icon ? (
        <View style={[styles.rowIcon, { backgroundColor: (iconColor ?? colors.primary) + '22' }]}>
          {leading ?? (icon ? <Icon name={icon} size={18} color={iconColor ?? colors.primary} /> : null)}
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.muted} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', marginLeft: space.sm }}>
        {typeof right === 'string' ? <Text style={styles.rowTitle}>{right}</Text> : right}
        {typeof rightSub === 'string' ? <Text style={styles.muted}>{rightSub}</Text> : rightSub}
      </View>
    </Pressable>
  );
}

export function Empty({ icon = 'sparkles-outline', text, action }: { icon?: string; text: string; action?: React.ReactNode }) {
  return (
    <View style={{ alignItems: 'center', padding: space.xl, gap: space.sm }}>
      <Icon name={icon} size={32} color={colors.faint} />
      <Muted style={{ textAlign: 'center' }}>{text}</Muted>
      {action}
    </View>
  );
}

/** Material linear progress (determinate). `value` 0..1. */
export function ProgressBar({ value, color = colors.primary, label, style }: { value: number; color?: string; label?: string; style?: StyleProp<ViewStyle> }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
      style={[styles.progressTrack, style]}
    >
      <View style={[styles.progressFill, { width: `${v * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Banner({ text, kind = 'info', onPress }: { text: string; kind?: 'info' | 'warn'; onPress?: () => void }) {
  const bg = kind === 'warn' ? colors.warnSoft : colors.primarySoft;
  const fg = kind === 'warn' ? colors.warnText : colors.primary;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.banner, { backgroundColor: bg }]}>
      <Icon name={kind === 'warn' ? 'alert-circle' : 'information-circle'} size={18} color={fg} />
      <Text style={{ color: fg, flex: 1, fontSize: 13 }}>{text}</Text>
      {onPress ? <Icon name="chevron-forward" size={16} color={fg} /> : null}
    </Pressable>
  );
}

export const styles = themedSheet(() =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  footer: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
  },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm, marginTop: space.sm },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  label: { fontSize: 12, fontWeight: '600', color: colors.sub, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4 },
  muted: { color: colors.sub, fontSize: 13 },
  button: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 13, paddingHorizontal: 18, borderRadius: radius.md },
  buttonText: { fontSize: 15, fontWeight: '700' },
  input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, marginRight: 8, marginBottom: 8, maxWidth: 220 },
  chipText: { fontSize: 13, color: colors.text, fontWeight: '600' },
  segment: { flexDirection: 'row', backgroundColor: colors.segment, borderRadius: radius.md, padding: 3, marginBottom: space.md },
  segmentItem: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: radius.sm },
  segmentOn: { backgroundColor: colors.card },
  segmentText: { color: colors.sub, fontWeight: '600', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, gap: space.md },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, color: colors.text, fontWeight: '600' },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: colors.segment, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: space.md, borderRadius: radius.md, marginBottom: space.md },
  big: { fontSize: 32, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] },
  }),
);
