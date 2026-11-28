// Share image for a split, a person's open debts or a trip report: a preview you can see, then shared as a PNG (WhatsApp etc.).
// It always shows the real amounts (it's meant for the other person), even when the app hides amounts.
// It carries the PocketDuck logo, and when friends owe you, the payment QR you pick so they can scan and pay.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Button, Chip } from './components';
import { space } from './theme';
import { formatMoney } from '../lib/money';
import { longDate } from '../lib/dates';
import type { PaymentQr } from '../lib/paymentQr';
import { expectExternal } from '../services/appLock';
import { listPaymentQrs } from '../services/paymentQr';
import type { ShareLine } from '../services/splits';

const LOGO = require('../../assets/share-logo.png');

export interface ShareContent {
  title: string;
  date?: string;
  /** Big line under the title, e.g. "Total RM 120.00" or "Ali owes you RM 31.20". */
  headline: string;
  lines: ShareLine[];
  /** Shown under the title instead of `date`, e.g. a trip's dates. */
  subtitle?: string;
  /** More lists after `lines`, each under its own heading. */
  sections?: { title: string; lines: ShareLine[] }[];
  footer?: string;
  /** Friends owe you on this: offer your payment QR on the image. */
  payQr?: boolean;
}

// The card keeps fixed light colours: it is an image for someone else, not part of the app's theme.
const INK = '#16211D';
const SUB = '#5E6B66';
const LINE = '#E3E8E6';
const BRAND = '#1F7A5A';

export function ShareSheet({ content, onClose }: { content: ShareContent | null; onClose: () => void }) {
  const card = useRef<React.ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState(false);
  const db = useSQLiteContext();
  const router = useRouter();
  const [qrs, setQrs] = useState<PaymentQr[] | null>(null);
  const [qrId, setQrId] = useState<string | null>(null);
  const wantsQr = !!content?.payQr;

  // Fresh each time the sheet opens, so a QR added a moment ago shows up. The first QR is the default.
  useEffect(() => {
    if (!wantsQr) return;
    let live = true;
    listPaymentQrs(db)
      .then((list) => {
        if (!live) return;
        setQrs(list);
        setQrId(list[0]?.id ?? null);
      })
      .catch(() => live && setQrs([]));
    return () => {
      live = false;
    };
  }, [db, wantsQr, content]);

  const qr = wantsQr ? qrs?.find((q) => q.id === qrId) ?? null : null;
  const addQr = () => {
    onClose();
    router.push('/payment-qr');
  };

  const share = async () => {
    if (!card.current) return;
    setBusy(true);
    try {
      // view-shot's types predate React Native's new element type; the ref is a host view at runtime.
      const uri = await captureRef(card as unknown as Parameters<typeof captureRef>[0], { format: 'png', quality: 1, result: 'tmpfile' });
      if (Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
      expectExternal();
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: content?.title });
    } catch (e) {
      Alert.alert("Couldn't share", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={!!content} animationType="slide" transparent onRequestClose={onClose}>
      <View style={st.backdrop}>
        <View style={st.sheet}>
          <ScrollView contentContainerStyle={{ alignItems: 'center', paddingBottom: space.md }}>
            {content ? (
              <View ref={card} collapsable={false} style={st.card}>
                <View style={st.brandRow}>
                  <Image source={LOGO} style={st.logo} accessibilityIgnoresInvertColors />
                  <Text style={st.brand}>PocketDuck</Text>
                </View>
                <Text style={st.title}>{content.title}</Text>
                {content.subtitle ? <Text style={st.date}>{content.subtitle}</Text> : content.date ? <Text style={st.date}>{longDate(content.date)}</Text> : null}
                <Text style={st.headline}>{content.headline}</Text>
                <View style={st.rule} />
                <Lines lines={content.lines} />
                {content.sections?.map((s) => (
                  <View key={s.title}>
                    <Text style={st.section}>{s.title}</Text>
                    <Lines lines={s.lines} />
                  </View>
                ))}
                {content.footer ? <Text style={st.footer}>{content.footer}</Text> : null}
                {qr ? (
                  <View style={st.qrBlock}>
                    <View style={st.qrFrame}>
                      <Image source={{ uri: qr.image }} style={st.qr} resizeMode="contain" accessibilityLabel={`Payment QR: ${qr.name}`} />
                    </View>
                    <Text style={st.qrTitle}>Scan to pay me</Text>
                    <Text style={st.qrName}>{qr.name}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
          {wantsQr && qrs ? (
            qrs.length ? (
              <View style={st.qrPick}>
                <Text style={st.qrPickLabel}>Payment QR on the image</Text>
                <View style={st.chips}>
                  {qrs.map((q) => (
                    <Chip key={q.id} label={q.name} icon="qr-code-outline" selected={q.id === qrId} onPress={() => setQrId(q.id)} />
                  ))}
                  <Chip label="None" selected={qrId === null} onPress={() => setQrId(null)} />
                </View>
              </View>
            ) : (
              <Pressable accessibilityRole="button" onPress={addQr} style={({ pressed }) => [st.addQr, pressed && { opacity: 0.7 }]}>
                <Text style={st.addQrText}>Add your payment QR so friends can scan to pay</Text>
              </Pressable>
            )
          ) : null}
          <Text style={st.note}>The image shows the real amounts.</Text>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Cancel" kind="ghost" style={{ flex: 1 }} onPress={onClose} />
            <Button title="Share image" icon="share-social" style={{ flex: 1 }} onPress={share} loading={busy} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Lines({ lines }: { lines: ShareLine[] }) {
  return lines.map((l, i) => (
    <View key={i} style={st.line}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.name}>{l.name}</Text>
        {l.sub ? <Text style={st.sub}>{l.sub}</Text> : null}
      </View>
      <Text style={st.amount}>{formatMoney(l.amount)}</Text>
    </View>
  ));
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#F5F7F6', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.lg, maxHeight: '90%' },
  card: { width: 320, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, borderWidth: 1, borderColor: LINE },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  logo: { width: 28, height: 28, borderRadius: 7 },
  brand: { color: BRAND, fontWeight: '700', fontSize: 13, letterSpacing: 0.4 },
  title: { color: INK, fontSize: 20, fontWeight: '700' },
  date: { color: SUB, fontSize: 13, marginTop: 2 },
  headline: { color: INK, fontSize: 17, fontWeight: '700', marginTop: 12, fontVariant: ['tabular-nums'] },
  rule: { height: 1, backgroundColor: LINE, marginVertical: 12 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 },
  name: { color: INK, fontSize: 15, fontWeight: '600' },
  sub: { color: SUB, fontSize: 12, marginTop: 2 },
  amount: { color: INK, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  section: { color: SUB, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 14, marginBottom: 2 },
  footer: { color: SUB, fontSize: 13, marginTop: 12 },
  qrBlock: { alignItems: 'center', marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: LINE },
  // White all round: scanners need a plain border around the code, and the saved picture is cut tight to it.
  qrFrame: { width: 216, height: 216, padding: 14, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: LINE },
  qr: { width: '100%', height: '100%' },
  qrTitle: { color: INK, fontSize: 15, fontWeight: '700', marginTop: 10 },
  qrName: { color: SUB, fontSize: 13, marginTop: 2, textAlign: 'center' },
  qrPick: { marginTop: space.sm },
  qrPickLabel: { color: SUB, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  addQr: { marginTop: space.sm, paddingVertical: 10, alignItems: 'center' },
  addQrText: { color: BRAND, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  note: { color: '#5E6B66', fontSize: 12, textAlign: 'center', marginVertical: space.sm },
});
