import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { colors, radius, space, themedSheet } from './theme';

const ITEM_H = 44;
const VISIBLE = 5; // rows shown; the middle one is the selection
const PAD = ((VISIBLE - 1) / 2) * ITEM_H;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));


export function nowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function dayPart(h: number): string {
  if (h >= 5 && h < 12) return 'Morning';
  if (h >= 12 && h < 17) return 'Afternoon';
  if (h >= 17 && h < 21) return 'Evening';
  return 'Night';
}

function twelveHour(h: number, m: string): string {
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** One snapping scroll column. Commits a value when the scroll settles or an item is tapped. */
function Wheel({ values, value, onChange, label }: { values: string[]; value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<ScrollViewInstance>(null);
  const idx = Math.max(0, values.indexOf(value));
  const settled = useRef(-1); // index the wheel is resting on
  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [center, setCenter] = useState(idx);

  // Follow value changes that didn't come from this wheel (first open).
  useEffect(() => {
    if (settled.current === idx) return;
    const first = settled.current === -1;
    settled.current = idx;
    setCenter(idx);
    const id = setTimeout(() => ref.current?.scrollTo({ y: idx * ITEM_H, animated: !first }), 0);
    return () => clearTimeout(id);
  }, [idx]);

  useEffect(() => () => { if (endTimer.current) clearTimeout(endTimer.current); }, []);

  const indexAt = (y: number) => Math.min(values.length - 1, Math.max(0, Math.round(y / ITEM_H)));
  const commit = (i: number) => {
    settled.current = i;
    setCenter(i);
    if (values[i] !== value) onChange(values[i]);
  };
  const go = (i: number) => {
    ref.current?.scrollTo({ y: i * ITEM_H, animated: true });
    commit(i);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = indexAt(e.nativeEvent.contentOffset.y);
    if (i !== center) setCenter(i);
  };
  // A slow release may not start momentum, so settle shortly after the drag unless a fling begins.
  const onEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    if (endTimer.current) clearTimeout(endTimer.current);
    endTimer.current = setTimeout(() => commit(indexAt(y)), 180);
  };
  const onMomentumBegin = () => { if (endTimer.current) clearTimeout(endTimer.current); };
  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => commit(indexAt(e.nativeEvent.contentOffset.y));

  return (
    <View
      style={st.wheel}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: values[center] }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        const step = e.nativeEvent.actionName === 'increment' ? 1 : -1;
        go((center + step + values.length) % values.length);
      }}
    >
      <ScrollView
        ref={ref}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_H}
        decelerationRate="fast"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollEndDrag={onEndDrag}
        onMomentumScrollBegin={onMomentumBegin}
        onMomentumScrollEnd={onMomentumEnd}
        contentContainerStyle={{ paddingVertical: PAD }}
      >
        {values.map((v, i) => {
          const dist = Math.abs(i - center);
          return (
            <Pressable key={v} onPress={() => go(i)} style={st.item} importantForAccessibility="no">
              <Text style={[st.itemText, { opacity: dist === 0 ? 1 : dist === 1 ? 0.5 : 0.22 }, dist === 0 && st.itemOn]}>{v}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

type Props = {
  time: string; // "HH:MM"
  onChange: (time: string) => void;
  onRemove: () => void;
  onDone: () => void;
};

/** Time editor: big readout and hour/minute wheels. */
export function TimeWheel({ time, onChange, onRemove, onDone }: Props) {
  const [hh = '12', mm = '00'] = time.split(':');
  const h = Number(hh);

  return (
    <View>
      <View style={st.readout}>
        <Text style={st.big}>{hh}<Text style={st.colon}>:</Text>{mm}</Text>
        <Text style={st.part}>{twelveHour(h, mm)} · {dayPart(h)}</Text>
      </View>

      <View style={st.wheels}>
        <View pointerEvents="none" style={st.band} />
        <Wheel label="Hour" values={HOURS} value={hh} onChange={(v) => onChange(`${v}:${mm}`)} />
        <Text style={st.sep}>:</Text>
        <Wheel label="Minute" values={MINUTES} value={mm} onChange={(v) => onChange(`${hh}:${v}`)} />
      </View>

      <View style={st.actions}>
        <Pressable onPress={onRemove} style={st.ghost} accessibilityLabel="Remove time">
          <Text style={{ color: colors.sub, fontWeight: '600' }}>No time</Text>
        </Pressable>
        <Pressable onPress={onDone} style={({ pressed }) => [st.done, pressed && { opacity: 0.85 }]} accessibilityLabel="Done">
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    readout: { alignItems: 'center', marginBottom: space.md },
    big: { fontSize: 44, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'], letterSpacing: 1 },
    colon: { color: colors.primary },
    part: { fontSize: 13, color: colors.sub, marginTop: 2 },
    wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: ITEM_H * VISIBLE, marginBottom: space.md },
    band: { position: 'absolute', left: 0, right: 0, top: PAD, height: ITEM_H, borderRadius: radius.md, backgroundColor: colors.primarySoft },
    wheel: { width: 88, height: ITEM_H * VISIBLE },
    sep: { fontSize: 26, fontWeight: '800', color: colors.primary, marginHorizontal: space.sm },
    item: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
    itemText: { fontSize: 22, fontWeight: '500', color: colors.text, fontVariant: ['tabular-nums'] },
    itemOn: { fontSize: 26, fontWeight: '800', color: colors.primary },
    actions: { flexDirection: 'row', gap: space.sm },
    ghost: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: radius.md, backgroundColor: colors.pressed },
    done: { flex: 2, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: radius.md, backgroundColor: colors.primary },
  }),
);
