import React, { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as repo from '../db/repo';
import { AI_KEY, DEEPSEEK_KEY, DEFAULT_DEEPSEEK_MODEL, DEFAULT_GROQ_MODEL, DEFAULT_MODEL, GROQ_KEY, keyNameFor, loadAiConfig, type AiProvider, type ShareMode } from '../services/ai';
import { exportBackup, exportCsv, pickAndRestore } from '../services/backup';
import { Button, Card, Field, Icon, Label, ListRow, Muted, Screen, Segmented, Title } from '../ui/components';
import { colors, currentScheme, space } from '../ui/theme';
import { resetTheme, useAccent, useThemeMode } from '../ui/ThemeRoot';
import { ACCENT_IDS, ACCENTS } from '../lib/accent';
import { SecurityCard } from '../ui/SecurityCard';
import { deleteAllData } from '../services/resetData';
import { resetAmountsVisibility } from '../ui/privacy';
import { AiUsageCard } from '../ui/AiUsageCard';

/** What the AI card says for each provider. */
const PROVIDER_INFO: Record<AiProvider, { about: string; keyUrl: string; keyLink: string; model: string }> = {
  deepseek: {
    about: 'Your own DeepSeek key. Paid per scan from your DeepSeek balance (no free tier). Stored encrypted on this phone; images go straight from your phone to DeepSeek.',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyLink: 'Get a key at platform.deepseek.com →',
    model: DEFAULT_DEEPSEEK_MODEL,
  },
  gemini: {
    about: 'Free key from Google AI Studio (daily limits). Stored encrypted on this phone; images go straight from your phone to Google.',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyLink: 'Get a key at aistudio.google.com →',
    model: DEFAULT_MODEL,
  },
  groq: {
    about: 'Free key from Groq (daily limits). Stored encrypted on this phone; images go straight from your phone to Groq.',
    keyUrl: 'https://console.groq.com/keys',
    keyLink: 'Get a key at console.groq.com →',
    model: DEFAULT_GROQ_MODEL,
  },
};

export default function Settings() {
  const [themeMode, setThemeMode] = useThemeMode();
  const [accent, setAccent] = useAccent();
  const db = useSQLiteContext();
  const router = useRouter();
  const [provider, setProvider] = useState<AiProvider>('deepseek');
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [geminiModel, setGeminiModel] = useState('');
  const [deepseekModel, setDeepseekModel] = useState('');
  const [groqModel, setGroqModel] = useState('');
  const [worker, setWorker] = useState('');
  const [shareMode, setShareMode] = useState<ShareMode>('button');
  const [autoAdd, setAutoAdd] = useState(true);
  const [autoSwitch, setAutoSwitch] = useState(true);
  const [usageTick, setUsageTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const keyName = keyNameFor(provider);
  const info = PROVIDER_INFO[provider];
  const [model, setModel]: [string, (v: string) => void] =
    provider === 'deepseek' ? [deepseekModel, setDeepseekModel] : provider === 'groq' ? [groqModel, setGroqModel] : [geminiModel, setGeminiModel];

  useEffect(() => {
    (async () => {
      const c = await loadAiConfig(db);
      setProvider(c.provider);
      setShareMode(c.shareMode);
      setAutoAdd(c.autoAdd);
      setAutoSwitch((await repo.getSetting(db, 'ai_auto_switch')) !== '0');
      const [gm, dm, qm, url] = await Promise.all([
        repo.getSetting(db, 'ai_model'),
        repo.getSetting(db, 'deepseek_model'),
        repo.getSetting(db, 'groq_model'),
        repo.getSetting(db, 'worker_url'),
      ]);
      setGeminiModel(gm ?? '');
      setDeepseekModel(dm ?? '');
      setGroqModel(qm ?? '');
      setWorker(url ?? '');
      const has = async (n: string) => {
        try {
          return !!(await SecureStore.getItemAsync(n));
        } catch {
          return false;
        }
      };
      setSaved({ [AI_KEY]: await has(AI_KEY), [DEEPSEEK_KEY]: await has(DEEPSEEK_KEY), [GROQ_KEY]: await has(GROQ_KEY) });
    })();
  }, [db]);

  const savePriceServer = async () => {
    const url = worker.trim();
    // https only, except local development servers.
    if (url && !/^(https:\/\/[^\s/]+|http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?)/i.test(url)) return Alert.alert('Server URL', 'Use an https:// address.');
    await repo.setSetting(db, 'worker_url', url || null);
    Alert.alert('Saved', url ? 'Prices will come through your server.' : 'Prices will be fetched directly.');
  };

  const saveAi = async () => {
    await repo.setSetting(db, 'ai_provider', provider);
    await repo.setSetting(db, 'ai_model', geminiModel.trim() || null);
    await repo.setSetting(db, 'deepseek_model', deepseekModel.trim() || null);
    await repo.setSetting(db, 'groq_model', groqModel.trim() || null);
    await repo.setSetting(db, 'share_mode', shareMode);
    await repo.setSetting(db, 'auto_add_when_sure', autoAdd ? '1' : '0');
    await repo.setSetting(db, 'ai_auto_switch', autoSwitch ? '1' : '0');
    if (key.trim()) {
      try {
        await SecureStore.setItemAsync(keyName, key.trim());
        setSaved((s) => ({ ...s, [keyName]: true }));
        setKey('');
        setUsageTick((n) => n + 1);
      } catch {
        return Alert.alert('Key', 'Secure storage is not available on this device.');
      }
    }
    Alert.alert('Saved', 'Scanning settings saved.');
  };

  const clearKey = async () => {
    try {
      await SecureStore.deleteItemAsync(keyName);
    } catch {
      // nothing stored
    }
    setSaved((s) => ({ ...s, [keyName]: false }));
    setUsageTick((n) => n + 1);
  };

  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void, hint: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '600' }}>{label}</Text>
        <Muted>{hint}</Muted>
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );

  const wrap = (label: string, fn: () => Promise<unknown>) => async () => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Something went wrong', (e as Error).message);
    }
    setBusy(null);
  };

  const restore = () =>
    Alert.alert('Restore backup?', 'This replaces ALL data on this phone with the backup file. Make a backup first if unsure.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Choose file',
        style: 'destructive',
        onPress: wrap('restore', async () => {
          const n = await pickAndRestore(db);
          if (n !== null) Alert.alert('Restored', `${n} records restored.`);
        }),
      },
    ]);

  const confirmDelete = () =>
    Alert.alert(
      'Delete all local data?',
      'This permanently deletes your accounts, transactions, receipts, budgets, notification history, and settings from PocketDuck.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all data',
          style: 'destructive',
          onPress: wrap('delete', async () => {
            const cleanupComplete = await deleteAllData(db);
            resetAmountsVisibility();
            resetTheme();
            if (cleanupComplete) Alert.alert('Local data deleted', 'Add an account to start again.');
            else Alert.alert('Local records deleted', 'Some saved files or keys could not be removed. Try Delete all data again.');
          }),
        },
      ],
    );

  if (busy === 'delete') {
    return (
      <Screen>
        <Card>
          <Label>Deleting local data…</Label>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Appearance</Title>
      <Card>
        <Label>Theme</Label>
        <Segmented
          value={themeMode}
          onChange={setThemeMode}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ]}
        />
        <Muted>System follows your phone&apos;s dark mode setting.</Muted>
        <View style={{ height: space.sm }} />
        <Label>Accent colour</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {ACCENT_IDS.map((id) => {
            const selected = id === accent;
            return (
              <Pressable
                key={id}
                onPress={() => setAccent(id)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={ACCENTS[id].label}
                hitSlop={4}
                style={{ alignItems: 'center', gap: space.xs }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: ACCENTS[id][currentScheme()],
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 3,
                    borderColor: selected ? colors.text : 'transparent',
                  }}
                >
                  {selected ? <Icon name="checkmark" size={20} color="#fff" /> : null}
                </View>
                <Text style={{ fontSize: 12, color: selected ? colors.text : colors.sub, fontWeight: selected ? '700' : '400' }}>{ACCENTS[id].label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <SecurityCard />

      <Title>Split bills</Title>
      <Card style={{ paddingVertical: space.xs }}>
        <ListRow
          icon="qr-code"
          title="Payment QR"
          subtitle="Friends scan it on your shared bills"
          right={<Icon name="chevron-forward" size={18} color={colors.faint} />}
          onPress={() => router.push('/payment-qr')}
        />
      </Card>

      {/* iOS does not let apps read other apps' notifications, so this is Android-only. */}
      {Platform.OS === 'android' && (
        <>
          <Title>Bank notifications</Title>
          <Card style={{ paddingVertical: space.xs }}>
            <ListRow
              icon="notifications"
              title="Read payment notifications"
              subtitle="Turn on payment alerts for each account"
              right={<Icon name="chevron-forward" size={18} color={colors.faint} />}
              onPress={() => router.push('/bank-notifications')}
            />
          </Card>
        </>
      )}

      <Title>Scanning</Title>
      <Card>
        <Label>After the phone reads an image</Label>
        <Segmented
          value={shareMode}
          onChange={setShareMode}
          options={[
            { value: 'button', label: 'AI button' },
            { value: 'always', label: 'Always AI' },
            { value: 'ocr', label: 'No AI' },
          ]}
        />
        <Muted style={{ marginBottom: space.md }}>
          {shareMode === 'button'
            ? "Receipts and screenshots are read on this phone for free. When the phone can't read one (like a screenshot list), you're asked before AI is used. Tap \"Scan with AI\" any time for items or SST."
            : shareMode === 'always'
              ? 'AI reads every receipt after the phone does. Uses your AI credit on every scan.'
              : 'Free only: receipts are read on this phone, AI is never used. Screenshots with many rows need AI.'}
        </Muted>
        {toggle('Add automatically when sure', autoAdd, setAutoAdd, 'Saves a shared receipt straight away (with Undo) when the total and date are clear and the shop is one you have used before.')}
      </Card>

      <Title>AI</Title>
      <Card>
        <Segmented
          value={provider}
          onChange={(p) => (setProvider(p), setKey(''))}
          options={[
            { value: 'deepseek', label: 'DeepSeek' },
            { value: 'gemini', label: 'Gemini' },
            { value: 'groq', label: 'Groq' },
          ]}
        />
        <Muted style={{ marginBottom: space.md }}>{info.about}</Muted>
        <Text style={{ color: colors.primary, fontWeight: '700', marginBottom: space.md }} onPress={() => Linking.openURL(info.keyUrl)}>
          {info.keyLink}
        </Text>
        <Field
          label={saved[keyName] ? 'API key (saved — enter a new one to replace)' : 'API key'}
          value={key}
          onChangeText={setKey}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={saved[keyName] ? '••••••••' : 'Paste key'}
        />
        <Field label="Model (optional)" value={model} onChangeText={setModel} autoCapitalize="none" autoCorrect={false} placeholder={info.model} />
        {saved[keyName] ? <Button title="Remove saved key" kind="ghost" onPress={clearKey} /> : null}
        {toggle('Switch AI when one hits its limit', autoSwitch, setAutoSwitch, 'Tries your other saved keys (free Groq and Gemini first) instead of stopping the scan.')}
        <Button title="Save" icon="checkmark" onPress={saveAi} />
      </Card>

      <Title>AI use today</Title>
      <Card>
        <AiUsageCard refresh={usageTick} autoSwitch={autoSwitch} />
      </Card>

      <Title>Live prices</Title>
      <Card>
        <Muted style={{ marginBottom: space.md }}>
          Optional. Leave empty and prices come straight from Yahoo Finance, CoinGecko and Frankfurter. Add your PocketDuck server (Cloudflare Worker) to fetch and cache them there instead.
        </Muted>
        <Field label="Server URL (optional)" value={worker} onChangeText={setWorker} autoCapitalize="none" autoCorrect={false} placeholder="https://moneyrecord-api.<you>.workers.dev" keyboardType="url" />
        <Button title="Save" icon="checkmark" onPress={savePriceServer} />
      </Card>

      <Title>Backup & export</Title>
      <Card>
        <Muted style={{ marginBottom: space.md }}>
          Backups are a single file. Choose Google Drive in the share sheet to keep it safe. Your AI keys are never included. Import adds transactions from a CSV or Excel file (other apps, your own sheet, or a PocketDuck export).
        </Muted>
        <Button title="Back up now" icon="cloud-upload" onPress={wrap('backup', () => exportBackup(db))} loading={busy === 'backup'} disabled={!!busy && busy !== 'backup'} />
        <Button title="Restore from backup" icon="cloud-download" kind="secondary" onPress={restore} loading={busy === 'restore'} disabled={!!busy && busy !== 'restore'} style={{ marginTop: space.sm }} />
        <Button title="Import from CSV / Excel" icon="push" kind="secondary" onPress={() => router.push('/import')} style={{ marginTop: space.sm }} />
        <Button title="Advanced import (AI)" icon="sparkles" kind="secondary" onPress={() => router.push('/advanced-import')} style={{ marginTop: space.sm }} />
        <Button title="Export transactions (CSV)" icon="document-text" kind="secondary" onPress={wrap('csv', () => exportCsv(db))} loading={busy === 'csv'} style={{ marginTop: space.sm }} />
      </Card>
      <Title>Delete data</Title>
      <Card>
        <Muted style={{ marginBottom: space.md }}>Start fresh by deleting your local records and settings. Default categories are restored.</Muted>
        <Button title="Delete all data" icon="trash-outline" kind="danger" onPress={confirmDelete} loading={busy === 'delete'} disabled={!!busy && busy !== 'delete'} />
      </Card>

      <Title>Privacy</Title>
      <Card>
        <Label>What leaves your phone</Label>
        <Muted>• Receipts are read on this phone. An image (and the text read from it) leaves the phone only when AI runs: when you tap &quot;Scan with AI&quot;, or every scan if you chose &quot;Always AI&quot;. Location data is removed first.</Muted>
        <Muted>• Ticker symbols of your holdings, to fetch prices (Yahoo Finance, CoinGecko, Frankfurter). Not quantities or amounts.</Muted>
        <Muted>• Backup files, only where you choose to share them.</Muted>
        <Muted style={{ marginTop: space.sm }}>No ads, no account, no analytics in this version.</Muted>
      </Card>
    </Screen>
  );
}
