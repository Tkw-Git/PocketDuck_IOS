// Slim "Scanning 2 of 3 images" bar for Home while shared images are still being read. Tap → Scan inbox.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Icon, ProgressBar } from './components';
import { useScanBatch } from './scanJobs';
import { summarise } from '../lib/scanJobs';
import { colors, radius, space, themedSheet } from './theme';

export function ScanStatus() {
  const router = useRouter();
  const { batchId, jobs } = useScanBatch(null);
  const sum = summarise(jobs);
  if (!batchId || !sum.running) return null;
  const text = `Scanning ${Math.min(sum.finished + 1, sum.total)} of ${sum.total} image${sum.total > 1 ? 's' : ''}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${text}. Open the scan list`}
      onPress={() => router.push({ pathname: '/inbox', params: { batch: batchId } })}
      style={({ pressed }) => [st.bar, pressed && { backgroundColor: colors.pressed }]}
    >
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={st.text}>{text}</Text>
        <ProgressBar value={sum.progress} />
      </View>
      <Icon name="chevron-forward" size={18} color={colors.sub} />
    </Pressable>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      minHeight: 56,
      paddingHorizontal: space.lg,
      paddingVertical: space.sm,
      marginBottom: space.md,
      borderRadius: radius.md,
      backgroundColor: colors.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.line,
    },
    text: { color: colors.text, fontWeight: '600', fontSize: 14 },
  }),
);
