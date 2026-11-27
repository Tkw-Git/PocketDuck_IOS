import React, { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './components';
import { colors, radius, space, themedSheet } from './theme';

type ToastAction = { label: string; onPress: () => void };
type ToastMsg = { id: number; text: string; kind: 'ok' | 'error'; action?: ToastAction };
type Listener = (m: ToastMsg) => void;

const listeners = new Set<Listener>();
let nextId = 1;

/**
 * Show a short message at the top of the screen ("Added RM 12.50 · Food", "Amount is required").
 * With an action ("Undo") it stays a little longer and the button is tappable.
 */
export function toast(text: string, kind: 'ok' | 'error' = 'ok', action?: ToastAction) {
  const m = { id: nextId++, text, kind, action };
  listeners.forEach((l) => l(m));
}

/** Mount once near the app root. */
export function ToastHost() {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const [anim] = useState(() => new Animated.Value(0));
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const l: Listener = (m) => setMsg(m);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  useEffect(() => {
    if (!msg) return;
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    const id = setTimeout(
      () => {
        Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setMsg((cur) => (cur?.id === msg.id ? null : cur)));
      },
      msg.action ? 8000 : 2200,
    );
    return () => clearTimeout(id);
  }, [msg, anim]);

  if (!msg) return null;
  const error = msg.kind === 'error';
  return (
    <Animated.View
      pointerEvents={msg.action ? 'box-none' : 'none'}
      accessibilityLiveRegion="polite"
      style={[
        st.toast,
        { top: insets.top + space.sm, backgroundColor: error ? colors.danger : colors.toastBg },
        { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }] },
      ]}
    >
      <Icon name={error ? 'alert-circle' : 'checkmark-circle'} size={18} color="#fff" />
      <Text style={st.text}>{msg.text}</Text>
      {msg.action ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            msg.action!.onPress();
            setMsg(null);
          }}
          hitSlop={10}
          style={st.action}
        >
          <Text style={st.actionText}>{msg.action.label}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: space.lg,
    paddingVertical: 10,
    borderRadius: radius.lg,
    maxWidth: '92%',
    zIndex: 1000,
    elevation: 12,
  },
  text: { color: '#fff', fontWeight: '700', fontSize: 14, flexShrink: 1 },
  action: { marginLeft: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: '#FFFFFF2A' },
  actionText: { color: '#9BE3BF', fontWeight: '800', fontSize: 14 },
  }),
);
