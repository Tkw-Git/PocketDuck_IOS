// Payment QR: save your DuitNow / TNG / bank receive QR so it goes on shared bills and friends can scan to pay you.
// Pick a screenshot; the app finds the QR, cuts it out and keeps it on this phone (never uploaded).
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import * as ImagePicker from 'expo-image-picker';
import { Button, Card, Empty, Field, Icon, Muted, Screen } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { expectExternal } from '../services/appLock';
import { deletePaymentQr, listPaymentQrs, makeDefaultPaymentQr, qrFromPicture, savePaymentQr, wholePicture } from '../services/paymentQr';
import { qrPayeeName, suggestQrName, type PaymentQr } from '../lib/paymentQr';

type Draft = { id?: string; name: string; image: string; payload: string | null };

export default function PaymentQrScreen() {
  const db = useSQLiteContext();
  const { data: qrs, error, reload } = useFocusData((d) => listPaymentQrs(d));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [finding, setFinding] = useState(false);
  const [saving, setSaving] = useState(false);

  const pick = async () => {
    expectExternal();
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    if (res.canceled || !res.assets?.length) return;
    const uri = res.assets[0].uri;
    setFinding(true);
    try {
      const found = await qrFromPicture(uri);
      if (!found) {
        Alert.alert('No QR code found', "Couldn't read a QR code in that picture. Try a clearer screenshot of your QR, or keep the whole picture.", [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Keep whole picture', onPress: () => keepWhole(uri) },
          { text: 'Pick another', onPress: pick },
        ]);
        return;
      }
      const same = qrs?.find((q) => q.payload && q.payload === found.payload);
      if (same) {
        Alert.alert('Already saved', `This QR is already saved as "${same.name}".`);
        return;
      }
      setDraft({ name: suggestQrName(found.payload, qrs?.map((q) => q.name)), image: found.image, payload: found.payload });
    } catch (e) {
      Alert.alert("Couldn't use that picture", (e as Error).message);
    } finally {
      setFinding(false);
    }
  };

  const keepWhole = async (uri: string) => {
    setFinding(true);
    try {
      setDraft({ name: suggestQrName(null, qrs?.map((q) => q.name)), image: await wholePicture(uri), payload: null });
    } catch (e) {
      Alert.alert("Couldn't use that picture", (e as Error).message);
    } finally {
      setFinding(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await savePaymentQr(db, draft);
      setDraft(null);
      reload();
    } catch (e) {
      Alert.alert('Payment QR', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = (q: PaymentQr) =>
    Alert.alert('Delete this QR?', `"${q.name}" will no longer be offered on shared bills.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deletePaymentQr(db, q.id);
          setDraft(null);
          reload();
        },
      },
    ]);

  const makeDefault = async (q: PaymentQr) => {
    await makeDefaultPaymentQr(db, q.id);
    setDraft(null);
    reload();
  };

  if (!qrs) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load your payment QRs." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }

  if (draft) {
    const existing = draft.id ? qrs.find((q) => q.id === draft.id) : undefined;
    const payee = qrPayeeName(draft.payload);
    return (
      <Screen>
        <Card>
          <View style={st.bigFrame}>
            <Image source={{ uri: draft.image }} style={st.big} resizeMode="contain" accessibilityLabel="Your payment QR" />
          </View>
          {payee ? <Muted style={{ textAlign: 'center', marginBottom: space.md }}>Pays {payee}</Muted> : null}
          {!draft.payload ? (
            <Text style={st.warn}>The whole picture is kept because no QR code could be read in it. Check that a friend can scan it.</Text>
          ) : null}
          <Field label="Name on the bill" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} placeholder="DuitNow · Maybank" maxLength={40} autoFocus={!draft.id} />
          <Button title="Save" icon="checkmark" onPress={save} loading={saving} style={{ marginBottom: space.sm }} />
          {existing && qrs[0]?.id !== existing.id ? (
            <Button title="Make default" icon="star-outline" kind="secondary" onPress={() => makeDefault(existing)} style={{ marginBottom: space.sm }} />
          ) : null}
          {existing ? <Button title="Delete" icon="trash-outline" kind="danger" onPress={() => remove(existing)} style={{ marginBottom: space.sm }} /> : null}
          <Button title="Cancel" kind="ghost" onPress={() => setDraft(null)} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Icon name="qr-code-outline" size={22} color={colors.primary} />
          <Text style={st.body}>
            Add the QR friends can pay you with, like your DuitNow or TNG receive QR. It goes on your shared bills. It stays on this phone.
          </Text>
        </View>
      </Card>

      {qrs.length ? (
        <Card style={{ paddingVertical: 0, paddingHorizontal: space.md }}>
          {qrs.map((q, i) => (
            <Pressable
              key={q.id}
              accessibilityRole="button"
              accessibilityLabel={`${q.name}${i === 0 ? ', default' : ''}. Edit`}
              onPress={() => setDraft({ id: q.id, name: q.name, image: q.image, payload: q.payload })}
              style={({ pressed }) => [st.row, i < qrs.length - 1 && st.rowLine, pressed && { backgroundColor: colors.pressed }]}
            >
              <View style={st.thumbFrame}>
                <Image source={{ uri: q.image }} style={st.thumb} resizeMode="contain" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.name} numberOfLines={1}>{q.name}</Text>
                <Muted>{i === 0 ? 'Default on shared bills' : qrPayeeName(q.payload) ?? 'Tap to edit'}</Muted>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.sub} />
            </Pressable>
          ))}
        </Card>
      ) : null}

      <Button title={finding ? 'Finding the QR…' : qrs.length ? 'Add another QR' : 'Add QR from gallery'} icon="image-outline" onPress={pick} loading={finding} />
      <Muted style={{ marginTop: space.sm, textAlign: 'center' }}>Pick a screenshot of your QR. The app finds the code and cuts it out.</Muted>
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    body: { flex: 1, fontSize: 15, color: colors.text, lineHeight: 21 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    name: { fontSize: 16, fontWeight: '600', color: colors.text },
    // QR pictures always sit on white, in dark mode too, so they look the way a scanner sees them.
    thumbFrame: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: '#FFFFFF', padding: 4, borderWidth: 1, borderColor: colors.line },
    thumb: { width: '100%', height: '100%' },
    bigFrame: { alignSelf: 'center', width: 240, height: 240, borderRadius: radius.md, backgroundColor: '#FFFFFF', padding: 12, borderWidth: 1, borderColor: colors.line, marginBottom: space.md },
    big: { width: '100%', height: '100%' },
    warn: { color: colors.warnText, backgroundColor: colors.warnSoft, borderRadius: radius.sm, padding: space.sm, fontSize: 13, marginBottom: space.md },
  }),
);
