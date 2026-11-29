// Receipt history: every kept scan image (receipts and e-wallet / bank screenshots), newest first.
// Shows whether AI or the phone read it; tap to open the record, trash to delete the photo (or the records too).
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Button, Empty, Icon, Money, Muted, Screen, Segmented } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { toast } from '../ui/toast';
import * as repo from '../db/repo';
import { dropImage } from '../services/scan';
import { shortDate } from '../lib/dates';

type Row = Awaited<ReturnType<typeof repo.listReceiptPhotos>>[number];

const title = (r: Row) => (r.txns > 1 ? `${r.txns} transactions` : r.merchant || 'Receipt');

export default function Receipts() {
  const router = useRouter();
  const db = useSQLiteContext();
  const { data, error, reload } = useFocusData((d) => repo.listReceiptPhotos(d));
  const [filter, setFilter] = useState<'all' | 'ai'>('all');
  const [broken, setBroken] = useState<Set<string>>(new Set()); // image files that no longer open

  const removePhoto = async (r: Row) => {
    dropImage(await repo.clearReceiptPhoto(db, r.receipt_id));
    toast('Receipt photo deleted');
    reload();
  };
  const removeBoth = async (r: Row) => {
    dropImage(await repo.clearReceiptPhoto(db, r.receipt_id));
    await repo.deleteTransactionsForReceipt(db, r.receipt_id);
    toast(r.txns > 1 ? `Receipt and ${r.txns} transactions deleted` : 'Receipt and transaction deleted');
    reload();
  };
  const askDelete = (r: Row) =>
    Alert.alert('Delete this receipt?', `${title(r)}, ${shortDate(r.date)}.\nThe photo can't be brought back.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Photo only', onPress: () => removePhoto(r) },
      { text: r.txns > 1 ? `Photo + ${r.txns} records` : 'Photo + transaction', style: 'destructive', onPress: () => removeBoth(r) },
    ]);

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load your receipts." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }

  if (!data.length) {
    return (
      <Screen>
        <Empty
          icon="receipt-outline"
          text="No receipt photos yet. Scan a receipt or e-wallet screenshot, and its image shows up here."
          action={<Button title="Scan a receipt" icon="camera-outline" onPress={() => router.push('/scan')} />}
        />
      </Screen>
    );
  }

  const aiCount = data.filter((r) => r.ai).length;
  const rows = filter === 'ai' ? data.filter((r) => r.ai) : data;
  return (
    <Screen>
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: `All (${data.length})` },
          { value: 'ai', label: `AI scanned (${aiCount})` },
        ]}
      />
      <Muted style={{ marginVertical: space.md }}>Tap a receipt to open its transaction.</Muted>
      {rows.length ? (
        <View style={st.grid}>
          {rows.map((r) => (
            <Pressable
              key={r.receipt_id}
              accessibilityRole="button"
              accessibilityLabel={`${title(r)}, ${shortDate(r.date)}, ${r.ai ? 'read by AI' : 'read on the phone'}. Open`}
              onPress={() => router.push({ pathname: '/txn/[id]', params: { id: r.txn_id } })}
              style={({ pressed }) => [st.tile, pressed && { opacity: 0.8 }]}
            >
              {broken.has(r.receipt_id) ? (
                <View style={[st.thumb, { alignItems: 'center', justifyContent: 'center' }]}>
                  <Icon name="image-outline" size={28} color={colors.faint} />
                  <Text style={st.date}>Photo missing</Text>
                </View>
              ) : (
                <Image source={{ uri: r.image_uri }} style={st.thumb} resizeMode="cover" onError={() => setBroken((b) => new Set(b).add(r.receipt_id))} />
              )}
              <View style={[st.badge, { backgroundColor: r.ai ? colors.primary : 'rgba(0,0,0,0.6)' }]}>
                <Icon name={r.ai ? 'sparkles' : 'phone-portrait-outline'} size={11} color="#fff" />
                <Text style={st.badgeText}>{r.ai ? 'AI' : 'Phone'}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete receipt ${title(r)}`} hitSlop={8} onPress={() => askDelete(r)} style={st.trash}>
                <Icon name="trash-outline" size={16} color="#fff" />
              </Pressable>
              <View style={st.info}>
                <Text style={st.name} numberOfLines={1}>{title(r)}</Text>
                <View style={st.meta}>
                  <Text style={st.date} numberOfLines={1}>
                    {r.screenshot ? 'Screenshot · ' : ''}{shortDate(r.date)}{r.items ? ` · ${r.items} item${r.items > 1 ? 's' : ''}` : ''}
                  </Text>
                  {r.txns > 1 ? null : <Money cents={r.type === 'income' ? r.amount : -r.amount} style={st.amount} />}
                </View>
              </View>
            </Pressable>
          ))}
        </View>
      ) : (
        <Empty icon="sparkles-outline" text="No AI-scanned receipts yet." />
      )}
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.md },
    tile: { width: '48.5%', backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden' },
    thumb: { width: '100%', aspectRatio: 3 / 4, backgroundColor: colors.line },
    badge: { position: 'absolute', top: space.sm, left: space.sm, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10 },
    badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    trash: { position: 'absolute', top: space.sm, right: space.sm, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
    info: { padding: space.sm },
    name: { color: colors.text, fontWeight: '700', fontSize: 14 },
    meta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginTop: 2 },
    date: { color: colors.sub, fontSize: 12, flexShrink: 1 },
    amount: { color: colors.text, fontSize: 13, fontWeight: '600' },
  }),
);
