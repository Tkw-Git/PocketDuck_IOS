// One save at a time, so a quick double tap on Add can't save the same record twice.
// A Pressable only greys out after React re-renders, and both taps can land before that.

export interface SaveGuard {
  busy: boolean;
}

/**
 * Wraps a save handler. While it runs, further calls do nothing.
 * `work` returns true when it saved and its button is going away (the screen closes, or a "Saved" card replaces
 * the form): the guard then stays on, so a late tap still can't save again; set `guard.busy = false` when the form
 * comes back (Undo, fresh data). When `work` returns false (a check failed, the user cancelled) or throws,
 * the guard is released.
 */
export function guarded<A extends unknown[]>(guard: SaveGuard, work: (...args: A) => Promise<boolean>) {
  return async (...args: A): Promise<void> => {
    if (guard.busy) return;
    guard.busy = true;
    let keep = false;
    try {
      keep = await work(...args);
    } finally {
      if (!keep) guard.busy = false;
    }
  };
}
