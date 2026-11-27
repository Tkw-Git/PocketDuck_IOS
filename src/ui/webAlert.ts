// react-native-web's Alert.alert is a no-op, so in the browser preview validation messages,
// confirmations and delete buttons silently did nothing. This maps Alert.alert onto the
// browser's own dialogs. It only runs on web; Android and iOS keep their native dialogs.
import { Alert, Platform, type AlertButton } from 'react-native';

export function webAlert(title: string, message?: string, buttons?: AlertButton[]) {
  const text = [title, message].filter(Boolean).join('\n\n');
  const list = buttons ?? [];
  const cancel = list.find((b) => b.style === 'cancel');
  const actions = list.filter((b) => b !== cancel);
  if (actions.length === 0) {
    window.alert(text);
    cancel?.onPress?.();
    return;
  }
  if (actions.length === 1 && !cancel) {
    window.alert(text);
    actions[0].onPress?.();
    return;
  }
  // One OK/Cancel question per action; the first one the user accepts runs.
  for (const b of actions) {
    const q = actions.length > 1 || !cancel ? `${text}\n\nPress OK to "${b.text ?? 'OK'}".` : `${text}\n\nPress OK to ${b.text ?? 'continue'}.`;
    if (window.confirm(q)) {
      b.onPress?.();
      return;
    }
  }
  cancel?.onPress?.();
}

export function installWebAlert() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') Alert.alert = webAlert;
}
