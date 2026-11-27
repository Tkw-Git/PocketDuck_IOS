// Settings → Bank notifications: grant Android access and choose a source for each account.
import React, { useState } from 'react';
import { ActivityIndicator, Alert, AppState, PermissionsAndroid, Platform, Pressable, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Card, Empty, Icon, Label, Muted, Screen } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { ingestNotifications, lastTestResult, notificationOptions, notifStatus, reconnectListener, recentNotifLog, saveNotificationSource, sendTestNotification, type NotifApp } from '../services/notifications';
import { openAccessSettings, openAppInfo, openBatterySettings } from '../../modules/notification-capture';
import { expectExternal } from '../services/appLock';
import { parseNotification } from '../lib/notifParse';
import { formatMoney } from '../lib/money';
import { providerFor } from '../lib/banks';
import { ProviderBadge } from '../ui/BankLogo';

export default function BankNotifications() {
  const router = useRouter();
  const { data, error, reload, db } = useFocusData(async (d) => {
    const [options, log, test] = await Promise.all([notificationOptions(d), recentNotifLog(d), lastTestResult(d)]);
    return { ...options, log, test, status: notifStatus() };
  });
  const [showLog, setShowLog] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<'idle' | 'waiting' | 'failed'>('idle');
  const [reconnecting, setReconnecting] = useState(false);

  // Coming back from Android's Notification access screen: re-check.
  useFocusEffect(
    React.useCallback(() => {
      const sub = AppState.addEventListener('change', (s) => s === 'active' && reload());
      return () => sub.remove();
    }, [reload]),
  );

  if (!data) {
    return (
      <Screen>
        {error ? (
          <Empty icon="alert-circle-outline" text="Couldn't load this screen." action={<Button title="Try again" kind="secondary" onPress={reload} />} />
        ) : (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </Screen>
    );
  }
  const { apps, accounts, links, preferred, log, test, status } = data;
  if (!status.available) {
    return (
      <Screen>
        <Empty icon="notifications-off-outline" text="Reading bank notifications needs the PocketDuck app build on an Android phone (not Expo Go or the browser)." />
      </Screen>
    );
  }

  const update = async (accountId: string, app: NotifApp | null, enabled: boolean) => {
    setSaving(true);
    try {
      await saveNotificationSource(db, accountId, app, enabled);
      await reload();
    } catch (e) {
      Alert.alert("Couldn't update notifications", (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const last = log[0];
  const lastApp = last ? apps.find((a) => a.package === last.package)?.label ?? last.package : null;

  const state = status.state;
  const appsReady = links.some((l) => apps.some((a) => a.package === l.package && a.installed));
  const testOk = !!test?.ok;
  const blocked = !!state?.restrictedLikely && !status.access;
  const go = (fn: () => void) => () => {
    expectExternal();
    fn();
  };

  const runTest = async () => {
    if (Platform.OS === 'android' && (state?.sdk ?? 0) >= 33) {
      const r = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never);
      if (r !== PermissionsAndroid.RESULTS.GRANTED) {
        return Alert.alert('Test notification', 'Allow PocketDuck to show notifications for the test, or skip it and make a small real payment.');
      }
    }
    if (!sendTestNotification()) return Alert.alert('Test notification', 'Android did not let PocketDuck post the test. Allow notifications for PocketDuck in App info.');
    setTesting('waiting');
    // The listener stores it within a second; pull it in and read it.
    const sentAt = Date.now();
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      await ingestNotifications(db);
      const t = await lastTestResult(db);
      // Only this test counts, not an earlier one from the last minute.
      if (t && t.at >= sentAt - 5_000) {
        setTesting('idle');
        return reload();
      }
    }
    setTesting('failed');
  };

  // Older app builds don't report this (undefined): show nothing then.
  const notListening = status.access && state?.connected === false;
  const killerPhone = /xiaomi|redmi|poco|oppo|vivo|realme|oneplus|huawei|honor|samsung/i.test(state?.manufacturer ?? '');
  const reconnect = async () => {
    setReconnecting(true);
    try {
      reconnectListener();
      // Android connects it within a second or two; anything still in the notification shade is read then.
      await new Promise((r) => setTimeout(r, 2500));
      await ingestNotifications(db);
      await reload();
    } finally {
      setReconnecting(false);
    }
  };

  const testBody =
    testing === 'waiting'
      ? 'Waiting for the test notification…'
      : testing === 'failed'
        ? 'The test didn’t arrive. PocketDuck asked Android to reconnect — try again. If it still fails, set PocketDuck’s battery use to Unrestricted, or turn notification access off and on again.'
        : testOk
          ? `Works. The test “RM1.00 to Test Shop” was caught and read at ${new Date(test!.at).toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit' })}.`
          : 'PocketDuck posts a fake “RM1.00 to Test Shop” notification and checks it can read it. Nothing is saved.';

  return (
    <Screen>
      <Text style={st.lead}>Turn on payment alerts for the accounts you want to track. Alerts from those apps go to the Review queue.</Text>

      {blocked ? (
        <Step
          n={1}
          done={false}
          title="Allow restricted settings"
          body="Android blocks Notification access for apps installed from an APK (not the Play Store). Open App info → tap ⋮ (top right) → “Allow restricted settings” → confirm with your PIN or fingerprint. Then come back here."
          action={<Button title="Open App info" icon="open-outline" kind="secondary" onPress={go(openAppInfo)} />}
        />
      ) : null}
      <Step
        n={blocked ? 2 : 1}
        done={status.access}
        title="Turn on notification access"
        body={status.access ? 'On. Android lets PocketDuck read notifications.' : 'In the list, tap PocketDuck and turn it on. If the switch is greyed out, do the step above first.'}
        action={!status.access ? <Button title="Open notification access" icon="notifications-outline" onPress={go(openAccessSettings)} /> : null}
      />
      <Step
        n={blocked ? 3 : 2}
        done={appsReady}
        title="Enable alerts for your accounts"
        body={appsReady ? 'You can change sources and switches below.' : 'Pick the banking app for each account you want to track, then turn on its switch.'}
      />
      <Step
        n={blocked ? 4 : 3}
        done={testOk}
        title="Send a test"
        body={testBody}
        action={status.access ? <Button title={testOk ? 'Test again' : 'Send a test'} icon="paper-plane-outline" kind="secondary" loading={testing === 'waiting'} onPress={runTest} /> : null}
      />
      {notListening ? (
        <Card style={{ borderWidth: 1, borderColor: colors.danger }}>
          <Text style={st.stepTitle}>PocketDuck isn’t listening right now</Text>
          <Muted style={{ marginVertical: space.sm }}>
            Android stopped the notification reader, usually because the phone closed PocketDuck in the background. Alerts that come in now are missed. Tap Reconnect; alerts still in your notification shade are read again.
          </Muted>
          <Button title="Reconnect" icon="refresh-outline" loading={reconnecting} onPress={reconnect} />
        </Card>
      ) : null}
      {status.access && state && (!state.batteryUnrestricted || (notListening && killerPhone)) ? (
        <Card>
          <Text style={st.stepTitle}>Don’t let Android stop PocketDuck</Text>
          <Muted style={{ marginVertical: space.sm }}>
            {killerPhone
              ? `${state.manufacturer} phones can stop apps in the background, and payments are missed. Set PocketDuck’s battery use to “Unrestricted” / “No restrictions”, turn on “Auto-start” / “Allow background activity” for PocketDuck if your phone has it, and don’t swipe PocketDuck away from Recent apps (or lock it there).`
              : 'Set PocketDuck’s battery use to “Unrestricted” so alerts aren’t missed while the app is closed.'}
          </Muted>
          <Button title="Open battery settings" icon="battery-charging-outline" kind="secondary" onPress={go(openBatterySettings)} />
        </Card>
      ) : null}
      {status.access ? (
        <Muted style={{ marginBottom: space.md }}>
          {state?.connected ? 'Listening now. ' : ''}
          {last
            ? `Last caught ${new Date(last.posted_at).toLocaleString('en-MY', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} (${lastApp}).`
            : 'No payment notification caught yet.'}
        </Muted>
      ) : null}

      <Text style={st.section}>Your accounts</Text>
      {accounts.length ? (
        <Card style={{ paddingVertical: 0, paddingHorizontal: space.md }}>
          {accounts.map((account, i) => {
            const accountLinks = links.filter((l) => l.account_id === account.id);
            const enabled = accountLinks.length > 0;
            const provider = providerFor(account);
            const matches = (app: NotifApp) => !!provider && app.provider === provider.key;
            const source = apps.find((app) => app.package === accountLinks[0]?.package)
              ?? apps.find((app) => app.package === preferred.get(account.id))
              ?? apps.find((app) => app.installed && matches(app))
              ?? apps.find(matches);
            // Only this account's own bank / e-wallet apps (plus the one already chosen).
            const own = apps.filter((app) => matches(app) || app.package === source?.package);
            const options = own.length ? own : apps.filter((app) => app.installed);
            const shared = accountLinks.some((link) => links.some((other) => other.package === link.package && other.account_id !== account.id));
            return (
            <View key={account.id} style={[st.app, i < accounts.length - 1 && st.line]}>
              <View style={st.appHead}>
                <ProviderBadge account={account} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.appName} numberOfLines={1}>{account.name}</Text>
                  <Muted>{accountLinks.length > 1 ? accountLinks.map((l) => l.label).join(', ') : source ? `${source.label}${source.installed ? '' : ' · Install app first'}` : 'Choose a banking app'}</Muted>
                </View>
                <Switch
                  value={enabled}
                  disabled={saving}
                  onValueChange={(on) => {
                    if (on && !source?.installed) {
                      setPicking(account.id);
                      return;
                    }
                    void update(account.id, source ?? null, on);
                  }}
                  accessibilityLabel={`Read payment notifications for ${account.name}`}
                  trackColor={{ true: colors.primary, false: colors.line }}
                />
              </View>
              {shared ? <Muted>Choose the account in Review when this app sends an alert.</Muted> : null}
              <Button title={picking === account.id ? 'Close app list' : source ? 'Change app' : 'Choose app'} kind="ghost" disabled={saving} onPress={() => setPicking(picking === account.id ? null : account.id)} />
              {picking === account.id ? (
                <View style={{ marginTop: space.sm }}>
                  <Label>Notification source</Label>
                  {options.map((app) => (
                    <Button key={app.package} title={app.installed ? app.label : `${app.label} · Install app first`} kind="secondary"
                      icon={app.package === source?.package ? 'checkmark' : undefined} disabled={saving || !app.installed} style={{ marginBottom: space.sm }}
                      onPress={() => {
                        setPicking(null);
                        void update(account.id, app, enabled);
                      }} />
                  ))}
                  <Muted>More apps appear after they post a notification with an RM amount while Android notification access is on. Enable payment alerts in the bank or e-wallet app as well.</Muted>
                </View>
              ) : null}
            </View>
            );
          })}
        </Card>
      ) : (
        <Empty icon="wallet-outline" text="Add a supported bank or e-wallet account (like Ryt Bank, MAE or TNG) to set up payment alerts." action={<Button title="Manage accounts" kind="secondary" onPress={() => router.push('/accounts')} />} />
      )}
      <Muted style={{ marginBottom: space.lg, fontSize: 12 }}>
        Only the apps you turn on are read. Login codes and promotions are ignored. Nothing is added without your check in the Review queue.
      </Muted>

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showLog }} onPress={() => setShowLog((v) => !v)} style={st.logHead}>
        <Text style={st.sectionInline}>Recent notifications ({log.length})</Text>
        <Icon name={showLog ? 'chevron-up' : 'chevron-down'} size={18} color={colors.sub} />
      </Pressable>
      {showLog ? (
        <Card>
          {log.length ? (
            <>
              <Muted style={{ marginBottom: space.sm }}>Kept 30 days so the reader can be improved. Share them (you can change amounts first) if one was read wrong.</Muted>
              {log.map((l) => {
                const p = parseNotification(l.title ?? '', l.text ?? '');
                return (
                  <View key={l.id} style={st.logRow}>
                    <Text style={st.logTitle} numberOfLines={1}>{l.title || l.package}</Text>
                    <Text style={st.logText}>{l.text}</Text>
                    <Muted style={{ fontSize: 12 }}>{p ? `Read as ${p.kind} ${formatMoney(p.amount)}${p.merchant ? ` · ${p.merchant}` : ''}` : 'Not a payment (ignored)'}</Muted>
                  </View>
                );
              })}
              <Button
                title="Share these texts"
                icon="share-outline"
                kind="secondary"
                onPress={() => {
                  expectExternal();
                  Share.share({ message: log.map((l) => `[${l.package}] ${l.title ?? ''} — ${l.text ?? ''}`).join('\n') }).catch((e) => Alert.alert("Couldn't share", (e as Error).message));
                }}
              />
            </>
          ) : (
            <Muted>Nothing caught yet.</Muted>
          )}
        </Card>
      ) : null}
    </Screen>
  );
}

function Step({ n, done, title, body, action }: { n: number; done: boolean; title: string; body: string; action?: React.ReactNode }) {
  return (
    <View style={[st.step, done && { borderColor: colors.primary }]}>
      <View style={st.stepHead} accessible accessibilityLabel={`Step ${n}, ${title}, ${done ? 'done' : 'to do'}`}>
        <View style={[st.stepNum, done && { backgroundColor: colors.primary }]}>
          {done ? <Icon name="checkmark" size={16} color="#fff" /> : <Text style={st.stepNumText}>{n}</Text>}
        </View>
        <Text style={st.stepTitle}>{title}</Text>
      </View>
      <Text style={st.stepBody} accessibilityLiveRegion="polite">
        {body}
      </Text>
      {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    lead: { fontSize: 15, color: colors.text, lineHeight: 21, marginBottom: space.md },
    step: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: 1, borderColor: colors.line },
    stepHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
    stepNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.segment, alignItems: 'center', justifyContent: 'center' },
    stepNumText: { fontWeight: '800', color: colors.text },
    stepTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
    stepBody: { fontSize: 14, color: colors.sub, lineHeight: 20 },
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginLeft: space.xs },
    sectionInline: { fontSize: 13, fontWeight: '700', color: colors.sub },
    app: { paddingVertical: space.md },
    line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    appHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
    appName: { fontSize: 15, fontWeight: '600', color: colors.text },
    logHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: space.xs },
    logRow: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, marginBottom: space.sm },
    logTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
    logText: { fontSize: 13, color: colors.text, marginVertical: 2 },
  }),
);
