// Share image for a split or a person's open debts: a preview you can see, then shared as a PNG (WhatsApp etc.).
// It always shows the real amounts (it's meant for the other person), even when the app hides amounts.
import React, { useRef, useState } from 'react';
import { Alert, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Button } from './components';
import { space } from './theme';
import { formatMoney } from '../lib/money';
import { longDate } from '../lib/dates';
import { expectExternal } from '../services/appLock';
import type { ShareLine } from '../services/splits';

export interface ShareContent {
  title: string;
  date?: string;
  /** Big line under the title, e.g. "Total RM 120.00" or "Ali owes you RM 31.20". */
  headline: string;
  lines: ShareLine[];
  footer?: string;
}

// The card keeps fixed light colours: it is an image for someone else, not part of the app's theme.
const INK = '#16211D';
const SUB = '#5E6B66';
const LINE = '#E3E8E6';
const BRAND = '#1F7A5A';

export function ShareSheet({ content, onClose }: { content: ShareContent | null; onClose: () => void }) {
  const card = useRef<React.ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState(false);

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
                <Text style={st.brand}>PocketDuck</Text>
                <Text style={st.title}>{content.title}</Text>
                {content.date ? <Text style={st.date}>{longDate(content.date)}</Text> : null}
                <Text style={st.headline}>{content.headline}</Text>
                <View style={st.rule} />
                {content.lines.map((l, i) => (
                  <View key={i} style={st.line}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={st.name}>{l.name}</Text>
                      {l.sub ? <Text style={st.sub}>{l.sub}</Text> : null}
                    </View>
                    <Text style={st.amount}>{formatMoney(l.amount)}</Text>
                  </View>
                ))}
                {content.footer ? <Text style={st.footer}>{content.footer}</Text> : null}
              </View>
            ) : null}
          </ScrollView>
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

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#F5F7F6', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.lg, maxHeight: '90%' },
  card: { width: 320, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, borderWidth: 1, borderColor: LINE },
  brand: { color: BRAND, fontWeight: '700', fontSize: 12, letterSpacing: 0.4, marginBottom: 10 },
  title: { color: INK, fontSize: 20, fontWeight: '700' },
  date: { color: SUB, fontSize: 13, marginTop: 2 },
  headline: { color: INK, fontSize: 17, fontWeight: '700', marginTop: 12, fontVariant: ['tabular-nums'] },
  rule: { height: 1, backgroundColor: LINE, marginVertical: 12 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 },
  name: { color: INK, fontSize: 15, fontWeight: '600' },
  sub: { color: SUB, fontSize: 12, marginTop: 2 },
  amount: { color: INK, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  footer: { color: SUB, fontSize: 13, marginTop: 12 },
  note: { color: '#5E6B66', fontSize: 12, textAlign: 'center', marginVertical: space.sm },
});
