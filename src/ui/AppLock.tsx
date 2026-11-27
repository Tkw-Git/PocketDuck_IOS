// Lock screen over the whole app (fingerprint / face, phone PIN as backup).
// It covers the screens instead of replacing them, so a share that arrives while locked is waiting underneath.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Modal, StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { Button } from './components';
import { colors, space, themedSheet } from './theme';
import { isAuthenticating, loadLock, onLockSettings, takeExternal, unlockWithPhone, type LockSettings } from '../services/appLock';
import { shouldLock } from '../lib/appLock';

export function AppLock() {
  const db = useSQLiteContext();
  const settings = useRef<LockSettings | null>(null);
  // null = settings not loaded yet: cover the app so nothing shows before we know.
  const [locked, setLocked] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prompting, setPrompting] = useState(false);
  const leftAt = useRef<number | null>(null);

  const asking = useRef(false);
  const prompt = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    setPrompting(true);
    setError(null);
    const r = await unlockWithPhone();
    asking.current = false;
    setPrompting(false);
    if (r.ok) setLocked(false);
    else if (r.error) setError("Couldn't unlock. Try again.");
  }, []);
  // Lock and ask straight away.
  const lock = useCallback(() => {
    setLocked(true);
    prompt();
  }, [prompt]);

  useEffect(() => {
    let alive = true;
    loadLock(db)
      .then((s) => {
        if (!alive) return;
        settings.current = s;
        if (s.enabled) lock(); // a cold start locks
        else setLocked(false);
      })
      .catch(() => alive && setLocked(false));
    const off = onLockSettings((s) => {
      settings.current = s;
      if (!s.enabled) setLocked(false);
    });
    return () => {
      alive = false;
      off();
    };
  }, [db, lock]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const s = settings.current;
      if (!s?.enabled) return;
      if (state === 'background') {
        if (!isAuthenticating()) leftAt.current = Date.now();
      } else if (state === 'active' && leftAt.current !== null) {
        const at = leftAt.current;
        leftAt.current = null;
        if (shouldLock({ enabled: s.enabled, lockAfter: s.lockAfter, leftAt: at, now: Date.now(), external: takeExternal(at) })) lock();
      }
    });
    return () => sub.remove();
  }, [lock]);

  if (locked === false) return null;
  if (locked === null) return <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} pointerEvents="auto" />;

  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => BackHandler.exitApp()}>
      <View style={st.wrap}>
        <Image source={require('../../assets/icon.png')} style={st.icon} accessibilityIgnoresInvertColors />
        <Text style={st.title} accessibilityRole="header">
          PocketDuck is locked
        </Text>
        <Text style={st.sub}>{error ?? 'Unlock with your fingerprint, face or phone PIN.'}</Text>
        <Button title="Unlock" icon="finger-print" onPress={prompt} loading={prompting} style={st.button} />
      </View>
    </Modal>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    wrap: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl },
    icon: { width: 88, height: 88, borderRadius: 22, marginBottom: space.xl },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: space.sm, textAlign: 'center' },
    sub: { fontSize: 15, color: colors.sub, textAlign: 'center', marginBottom: space.xl, maxWidth: 320 },
    button: { alignSelf: 'stretch', maxWidth: 360, width: '100%' },
  }),
);
