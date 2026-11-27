// A tiny "data changed" signal. Work that adds records outside the screen you are on
// (bank notifications, shared text, background scans) fires it, and screens loaded with
// useFocusData reload if they are open. Screens that aren't open reload on focus anyway.
type Listener = () => void;
const listeners = new Set<Listener>();

export function onDataChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function notifyDataChanged() {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // One screen failing to reload must not stop the others.
    }
  }
}
