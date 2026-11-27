import { useState } from 'react';
import { guarded, type SaveGuard } from '../lib/saveGuard';

/**
 * One save at a time for this screen or card (see lib/saveGuard.ts).
 * `wrap(work)` makes a press handler; `release()` lets it run again (Undo brought the form back, fresh data).
 */
export function useSaveGuard() {
  const [g] = useState(() => {
    const state: SaveGuard = { busy: false };
    return {
      wrap: <A extends unknown[]>(work: (...args: A) => Promise<boolean>) => guarded(state, work),
      release: () => {
        state.busy = false;
      },
    };
  });
  return g;
}
