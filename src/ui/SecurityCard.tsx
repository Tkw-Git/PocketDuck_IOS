// Settings → Security: app lock with the phone's own lock (fingerprint / face / PIN), lock timing, Recents preview.
import React, { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Switch, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { Card, Label, Muted, Segmented, Title } from './components';
import { colors, space } from './theme';
import { loadLock, lockLevel, saveLock, unlockWithPhone, type LockSettings } from '../services/appLock';
import { LOCK_AFTER_OPTIONS, lockHint, type LockAfter, type LockLevel } from '../lib/appLock';

export function SecurityCard() {
  const db = useSQLiteContext();
  const [s, setS] = useState<LockSettings | null>(null);
  const [level, setLevel] = useState<LockLevel>('none');

  useEffect(() => {
    loadLock(db).then(setS).catch(() => undefined);
    lockLevel().then(setLevel);
  }, [db]);

  if (!s) return null;
  const noLock = level === 'none';

  const toggleLock = async (on: boolean) => {
    if (!on) return setS(await saveLock(db, { enabled: false }));
    const lv = await lockLevel();
    setLevel(lv);
    if (lv === 'none') {
      return Alert.alert('Set a screen lock first', 'App lock uses your phone’s lock. Add a fingerprint, PIN or pattern in Android settings.', [
        { text: 'Not now', style: 'cancel' },
        ...(Platform.OS === 'android' ? [{ text: 'Open settings', onPress: () => Linking.sendIntent('android.settings.SECURITY_SETTINGS').catch(() => Linking.openSettings()) }] : []),
      ]);
    }
    // Check it works before turning it on, so you can't lock yourself out.
    const r = await unlockWithPhone();
    if (r.ok) setS(await saveLock(db, { enabled: true }));
  };

  return (
    <>
      <Title>Security</Title>
      <Card>
        <Row label="Lock with fingerprint or face" hint={lockHint(level)} value={s.enabled} onChange={toggleLock} disabled={noLock && !s.enabled} />
        {s.enabled ? (
          <>
            <Label>Lock after leaving the app</Label>
            <Segmented<`${LockAfter}`>
              value={`${s.lockAfter}`}
              onChange={async (v) => setS(await saveLock(db, { lockAfter: Number(v) as LockAfter }))}
              options={LOCK_AFTER_OPTIONS.map((o) => ({ value: `${o.value}` as `${LockAfter}`, label: o.label }))}
            />
            <Row
              label="Hide app in recent apps"
              hint="Shows a blank preview when you switch apps. Also blocks screenshots of PocketDuck."
              value={s.hideRecents}
              onChange={async (v) => setS(await saveLock(db, { hideRecents: v }))}
            />
          </>
        ) : null}
        <Muted style={{ fontSize: 12 }}>Opening the camera, a file or the share menu from PocketDuck does not lock it.</Muted>
      </Card>
    </>
  );
}

function Row({ label, hint, value, onChange, disabled }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md, minHeight: 48 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: disabled ? colors.sub : colors.text, fontWeight: '600', fontSize: 15 }}>{label}</Text>
        <Muted>{hint}</Muted>
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} trackColor={{ true: colors.primary, false: colors.line }} />
    </View>
  );
}
