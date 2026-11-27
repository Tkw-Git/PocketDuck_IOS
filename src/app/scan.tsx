import React, { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as repo from '../db/repo';
import { aiReady, loadAiConfig, providerName } from '../services/ai';
import { enqueue } from '../services/scanQueue';
import { ocrAvailable, scanDocument, scannerAvailable } from '../services/ocr';
import { openCheck } from '../services/checkSession';
import { expectExternal } from '../services/appLock';
import { Banner, Button, Card, Empty, Icon, Label, Muted, Screen, Title } from '../ui/components';
import { AccountChips } from '../ui/pickers';
import { useFocusData } from '../ui/hooks';
import { colors, space } from '../ui/theme';

export default function Scan() {
  const router = useRouter();
  const [account, setAccount] = useState<string | null>(null);
  const { data, db, error, reload } = useFocusData(async (d) => {
    const [cfg, accounts, pending, last] = await Promise.all([loadAiConfig(d), repo.listAccounts(d), repo.pendingCount(d), repo.getSetting(d, 'last_account')]);
    return { cfg, notReady: cfg.shareMode === 'ocr' ? 'AI is turned off in Settings → Scanning.' : aiReady(cfg), accounts, pending, last };
  });
  const acc = account ?? data?.last ?? data?.accounts[0]?.id ?? null;
  const onPhone = ocrAvailable();

  const setUp = (msg: string) => Alert.alert('Set up AI scanning', msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Open settings', onPress: () => router.push('/settings') }]);

  /** Receipts: one image -> "Check bill" (read on the phone, AI on request). */
  const receipt = async (source: 'camera' | 'library') => {
    if (!onPhone && data?.notReady) return setUp(data.notReady);
    if (acc) await repo.setSetting(db, 'last_account', acc);
    if (source === 'camera' && scannerAvailable()) {
      try {
        const uri = await scanDocument();
        if (!uri) return;
        openCheck({ uri }, 'camera');
        return router.push('/check');
      } catch {
        // fall back to the plain camera below
      }
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
    let res: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert('Camera', 'Allow camera access to scan receipts.');
      expectExternal();
      res = await ImagePicker.launchCameraAsync(opts);
    } else {
      expectExternal();
      res = await ImagePicker.launchImageLibraryAsync(opts);
    }
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    openCheck({ uri: a.uri, width: a.width, height: a.height }, source === 'camera' ? 'camera' : 'gallery');
    router.push('/check');
  };

  /** Screenshots: up to 5 -> AI -> Review queue. */
  const screenshots = async () => {
    if (data?.notReady) return setUp(`Screenshots with many rows need AI. ${data.notReady}`);
    expectExternal();
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: 5, exif: false });
    if (res.canceled || !res.assets?.length) return;
    // Each screenshot gets its own progress row in the Scan inbox; results wait in the Review queue.
    const batch = await enqueue(db, res.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height })), 'screenshot', { forceAi: true });
    router.push({ pathname: '/inbox', params: { batch } });
  };

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Card>
            <Empty
              icon="alert-circle-outline"
              text="Couldn't open Scan."
              action={<Button title="Try again" onPress={reload} />}
            />
          </Card>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityRole="progressbar" accessibilityLabel="Loading Scan" />
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      {onPhone ? (
        <Banner text={`Receipts are read on this phone for free.${data.notReady ? '' : ` "Scan with AI" (${providerName(data.cfg.provider)}) is there when you need items or SST.`}`} />
      ) : data.notReady ? (
        <Banner kind="warn" text={data.notReady} onPress={() => router.push('/settings')} />
      ) : null}
      {data.pending ? <Banner text={`${data.pending} waiting for review`} onPress={() => router.push('/review')} /> : null}

      <Label>Paid from</Label>
      <AccountChips accounts={data.accounts} value={acc} onChange={setAccount} />

      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', marginBottom: space.md }}>
          <Icon name="receipt-outline" size={28} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Title>Receipt</Title>
            <Muted>
              {onPhone ? 'Finds the total, date and shop on your phone, free and offline. ' : ''}
              {scannerAvailable() ? 'The camera crops and flattens the receipt for you.' : 'Reads merchant, items, service charge, SST and total.'}
            </Muted>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Camera" icon="camera" style={{ flex: 1 }} onPress={() => receipt('camera')} />
          <Button title="Gallery" icon="images" kind="secondary" style={{ flex: 1 }} onPress={() => receipt('library')} />
        </View>
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', marginBottom: space.md }}>
          <Icon name="phone-portrait-outline" size={28} color={colors.transfer} />
          <View style={{ flex: 1 }}>
            <Title>E-wallet / bank screenshot</Title>
            <Muted>One screenshot of TNG, GrabPay, ShopeePay, Boost, MAE or CIMB history becomes many transactions. Up to 5 at once. Uses AI. You see each one being read, then check them in the Review queue.</Muted>
          </View>
        </View>
        <Button title="Choose screenshots" icon="images" onPress={screenshots} />
      </Card>


      <Muted style={{ marginTop: space.lg, fontSize: 12 }}>
        Tip: share a receipt photo or screenshot from Gallery, WhatsApp or your e-wallet straight to PocketDuck.
      </Muted>
      <Muted style={{ marginTop: space.sm, fontSize: 12 }}>
        Privacy: receipts are read on this phone. The image is sent to the AI service only when AI runs. Location data is removed first, and nothing is saved until you confirm it.
      </Muted>
    </Screen>
  );
}
