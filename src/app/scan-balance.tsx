// Scan balance: a screenshot of a bank / e-wallet app -> provider + balance -> update that account or add it.
// Read on the phone first (free). Only asks the AI when the phone isn't sure.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as ImagePicker from 'expo-image-picker';
import * as repo from '../db/repo';
import { aiReady, loadAiConfig, providerName, runVision } from '../services/ai';
import { readText } from '../services/ocr';
import { prepareImage } from '../services/scan';
import { setAccountValue } from '../services/networth';
import { expectExternal } from '../services/appLock';
import { BALANCE_PROMPT, findBalance, readBalanceReply } from '../lib/balanceFinder';
import { detectProvider, providerFor, type Provider } from '../lib/banks';
import { parseModelJson } from '../lib/ocr';
import { formatMoney, validateAmount } from '../lib/money';
import { today } from '../lib/dates';
import { Banner, Button, Card, Field, Muted, Screen } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { ProviderBadge } from '../ui/BankLogo';
import { goBack } from '../ui/nav';
import { toast } from '../ui/toast';
import { colors, radius, space, themedSheet } from '../ui/theme';

type Phase = 'pick' | 'reading' | 'ai' | 'ready';
const LIAB = new Set<repo.AccountType>(['credit', 'loan']);

export default function ScanBalance() {
  const { account: accountParam } = useLocalSearchParams<{ account?: string }>();
  const db = useSQLiteContext();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('pick');
  const [image, setImage] = useState<string | null>(null);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const [accounts, setAccounts] = useState<repo.Account[]>([]);
  const [target, setTarget] = useState<repo.Account | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    repo.listAccounts(db).then(setAccounts);
  }, [db]);

  const matchFor = (p: Provider | null, label: string | null): repo.Account | null => {
    if (accountParam) return accounts.find((a) => a.id === accountParam) ?? null;
    if (p) {
      const hit = accounts.find((a) => providerFor(a)?.key === p.key);
      if (hit) return hit;
    }
    if (label) return accounts.find((a) => a.name.trim().toLowerCase() === label.trim().toLowerCase()) ?? null;
    return null;
  };

  const pick = async (source: 'camera' | 'library') => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
    let res: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert('Camera', 'Allow camera access to scan a balance.');
      expectExternal();
      res = await ImagePicker.launchCameraAsync(opts);
    } else {
      expectExternal();
      res = await ImagePicker.launchImageLibraryAsync(opts);
    }
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    read(a.uri, a.width, a.height);
  };

  const read = async (uri: string, w?: number, h?: number) => {
    setPhase('reading');
    setNote(null);
    try {
      const prepared = await prepareImage(uri, w, h);
      setImage(prepared.uri);
      let ocr = null;
      try {
        ocr = await readText(prepared.uri);
      } catch {
        ocr = null;
      }
      const guess = ocr ? findBalance(ocr.lines.map((l) => l.text)) : null;
      let p = guess?.provider ?? null;
      let bal = guess?.balance ?? null;
      let label: string | null = null;
      const fixed = accountParam ? accounts.find((a) => a.id === accountParam) ?? null : null;
      const sure = guess?.confidence === 'high' && (p || fixed);
      if (!sure) {
        const cfg = await loadAiConfig(db);
        const notReady = aiReady(cfg);
        if (!notReady && cfg.shareMode !== 'ocr') {
          setPhase('ai');
          try {
            const reply = readBalanceReply(parseModelJson(await runVision(cfg, BALANCE_PROMPT, prepared.base64, 'image/jpeg', ocr?.text ?? null, db)));
            p = detectProvider([reply.provider, reply.accountName].filter(Boolean).join(' ')) ?? p;
            bal = reply.balance ?? bal;
            label = reply.provider;
          } catch (e) {
            setNote(`${providerName(cfg.provider)} couldn't read it (${(e as Error).message}). Check the amount below.`);
          }
        } else if (!guess) {
          setNote(notReady ? `Reading on the phone isn't available in this build. ${notReady}` : 'Type the amount below.');
        } else if (guess.confidence !== 'high') {
          setNote('Not fully sure about this one. Check the amount below.');
        }
      }
      setProvider(p);
      setAmount(bal !== null ? (bal / 100).toFixed(2) : '');
      const t = matchFor(p, label);
      setTarget(t);
      setName(t?.name ?? p?.name ?? label ?? '');
    } catch (e) {
      setNote((e as Error).message);
    }
    setPhase('ready');
  };

  const cents = () => {
    const v = validateAmount(amount, 'Amount', { required: true });
    if ('error' in v) {
      Alert.alert('Amount', v.error);
      return null;
    }
    return v.cents;
  };

  const update = async () => {
    const c = cents();
    if (c === null || !target) return;
    setSaving(true);
    try {
      // A broker screenshot shows the whole account (cash + holdings).
      await setAccountValue(db, target.id, LIAB.has(target.type) ? -c : c, { total: target.type === 'investment' });
      toast(`${target.name} updated to ${formatMoney(c)}`);
      goBack(router);
    } catch (e) {
      Alert.alert('Not saved', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    const c = cents();
    if (c === null) return;
    if (!name.trim()) return Alert.alert('Name', 'Type a name for this account.');
    const p = provider ?? detectProvider(name);
    // EPF / ASNB are savings schemes (retirement assets); Moomoo, Rakuten Trade, StashAway, Versa are brokers.
    const RETIREMENT = new Set(['epf', 'asnb']);
    const type: repo.AccountType =
      p?.kind === 'ewallet' ? 'ewallet' : p?.kind === 'invest' ? (RETIREMENT.has(p.key) ? 'asset' : 'investment') : 'bank';
    setSaving(true);
    try {
      const id = await repo.saveAccount(db, {
        name: name.trim(),
        type,
        asset_class: type === 'asset' ? 'retirement' : null,
        opening_balance: c,
        icon: repo.iconFor(type),
        provider: p?.key ?? null,
      });
      if (type === 'asset') await repo.addBalanceEntry(db, id, c, today());
      toast(`${name.trim()} added`);
      goBack(router);
    } catch (e) {
      Alert.alert('Not saved', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (phase === 'pick') {
    return (
      <Screen>
        <Card>
          <Text style={st.h}>Scan a balance</Text>
          <Muted style={{ marginBottom: space.md }}>Take a screenshot of your bank or e-wallet app showing the balance. PocketDuck reads it on your phone and fills in the amount.</Muted>
          <Button title="Choose screenshot" icon="images-outline" onPress={() => pick('library')} />
          <Button title="Take a photo" icon="camera-outline" kind="secondary" onPress={() => pick('camera')} style={{ marginTop: space.sm }} />
        </Card>
      </Screen>
    );
  }

  if (phase === 'reading' || phase === 'ai') {
    return (
      <Screen>
        {image ? <Image source={{ uri: image }} style={st.img} resizeMode="contain" /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: colors.text, fontWeight: '700' }}>{phase === 'reading' ? 'Reading on your phone…' : 'Asking AI…'}</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      {note ? <Banner kind="warn" text={note} /> : null}
      <Card>
        <View style={st.provRow}>
          <ProviderBadge provider={provider ?? undefined} account={target} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={st.provName}>{provider ? provider.name : target ? target.name : 'Unrecognized provider'}</Text>
            <Muted>{provider || target ? (target ? `Matches your account “${target.name}”` : 'New account') : 'Not in our bank list. Type a name below'}</Muted>
          </View>
        </View>
        <AmountField label="Amount" value={amount} onChange={setAmount} big />
      </Card>

      <Card>
        {target ? (
          <>
            <Button title={`Update ${target.name}`} icon="checkmark" onPress={update} loading={saving} />
            <Muted style={{ fontSize: 12, marginTop: space.sm }}>Records the new balance as of today. The difference is a balance adjustment, not spending or income.</Muted>
            {!accountParam ? <Button title="Add as a new account instead" kind="ghost" onPress={() => setTarget(null)} style={{ marginTop: space.sm }} /> : null}
          </>
        ) : (
          <>
            <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. TNG, Maybank Savings" />
            <Button title="Add account" icon="add" onPress={add} loading={saving} />
          </>
        )}
      </Card>
      <Button title="Scan another" icon="scan-outline" kind="ghost" onPress={() => setPhase('pick')} />
      {image ? <Image source={{ uri: image }} style={st.img} resizeMode="contain" accessibilityLabel="The screenshot you scanned" /> : null}
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    h: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: space.xs },
    img: { width: '100%', height: 260, borderRadius: radius.lg, backgroundColor: colors.line, marginVertical: space.md },
    provRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
    provName: { fontSize: 17, fontWeight: '700', color: colors.text },
  }),
);
