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

const MAX_PICK = 5;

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

  /** Camera: one receipt -> "Check bill" (read on the phone first; AI only if you agree). */
  const camera = async () => {
    if (!onPhone && data?.notReady) return setUp(data.notReady);
    if (acc) await repo.setSetting(db, 'last_account', acc);
    if (scannerAvailable()) {
      try {
        const uri = await scanDocument();
        if (!uri) return;
        openCheck({ uri }, 'camera');
        return router.push('/check');
      } catch {
        // fall back to the plain camera below
      }
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera', 'Allow camera access to scan receipts.');
    expectExternal();
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    openCheck({ uri: a.uri, width: a.width, height: a.height }, 'camera');
    router.push('/check');
  };

  /**
   * Gallery: receipts and e-wallet / bank screenshots alike, up to 5. Every image is read on the phone first;
   * when the phone can't read one (a transaction list, no total), the user is asked before AI is used.
   * One image opens "Check bill"; several go to the Scan inbox, one progress row each.
   */
  const gallery = async () => {
    if (!onPhone && data?.notReady) return setUp(data.notReady);
    if (acc) await repo.setSetting(db, 'last_account', acc);
    expectExternal();
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: MAX_PICK, exif: false });
    if (res.canceled || !res.assets?.length) return;
    const images = res.assets.slice(0, MAX_PICK).map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
    if (images.length === 1) {
      openCheck(images[0], 'gallery');
      return router.push('/check');
    }
    const batch = await enqueue(db, images, 'gallery');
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
        <Banner text={`Images are read on this phone for free.${data.notReady ? '' : data.cfg.shareMode === 'always' ? ` AI (${providerName(data.cfg.provider)}) then reads every image (Always AI).` : ` AI (${providerName(data.cfg.provider)}) only runs when you say so.`}`} />
      ) : data.notReady ? (
        <Banner kind="warn" text={data.notReady} onPress={() => router.push('/settings')} />
      ) : null}
      {data.pending ? <Banner text={`${data.pending} waiting for review`} onPress={() => router.push('/review')} /> : null}

      <Label>Paid from</Label>
      <AccountChips accounts={data.accounts} value={acc} onChange={setAccount} />

      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', marginBottom: space.md }}>
          <Icon name="scan-outline" size={28} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Title>Receipt or screenshot</Title>
            <Muted>
              {onPhone ? 'Read on your phone first, free and offline. ' : ''}
              {`Gallery takes receipts and TNG, GrabPay, ShopeePay, Boost or bank screenshots, up to ${MAX_PICK} at once.`}
              {data.notReady || data.cfg.shareMode === 'always' ? '' : " If the phone can't read one, you're asked before AI is used."}
            </Muted>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Camera" icon="camera" style={{ flex: 1 }} onPress={camera} />
          <Button title="Gallery" icon="images" kind="secondary" style={{ flex: 1 }} onPress={gallery} />
        </View>
      </Card>

      <Button title="Receipt history" icon="receipt-outline" kind="secondary" style={{ marginTop: space.md }} onPress={() => router.push('/receipts')} />

      <Muted style={{ marginTop: space.lg, fontSize: 12 }}>
        Tip: share a receipt photo or screenshot from Gallery, WhatsApp or your e-wallet straight to PocketDuck.
      </Muted>
      <Muted style={{ marginTop: space.sm, fontSize: 12 }}>
        Privacy: receipts are read on this phone. The image is sent to the AI service only when AI runs. Location data is removed first, and nothing is saved until you confirm it.
      </Muted>
    </Screen>
  );
}
