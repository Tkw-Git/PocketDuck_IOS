import { describe, expect, it } from 'vitest';
import { guarded, type SaveGuard } from './saveGuard';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('guarded', () => {
  it('runs a double tap only once', async () => {
    const g: SaveGuard = { busy: false };
    let saves = 0;
    const save = guarded(g, async () => {
      await tick();
      saves++;
      return true;
    });
    await Promise.all([save(), save()]);
    expect(saves).toBe(1);
  });

  it('stays on after a save, until released', async () => {
    const g: SaveGuard = { busy: false };
    let saves = 0;
    const save = guarded(g, async () => {
      saves++;
      return true;
    });
    await save();
    await save(); // late tap while the screen closes
    expect(saves).toBe(1);
    g.busy = false; // Undo brought the form back
    await save();
    expect(saves).toBe(2);
  });

  it('is released when a check fails, so the user can fix it and tap again', async () => {
    const g: SaveGuard = { busy: false };
    let tries = 0;
    const save = guarded(g, async () => {
      tries++;
      return false;
    });
    await save();
    await save();
    expect(tries).toBe(2);
    expect(g.busy).toBe(false);
  });

  it('is released when the save throws', async () => {
    const g: SaveGuard = { busy: false };
    const save = guarded(g, async () => {
      throw new Error('disk full');
    });
    await expect(save()).rejects.toThrow('disk full');
    expect(g.busy).toBe(false);
  });

  it('passes arguments through', async () => {
    const g: SaveGuard = { busy: false };
    const seen: (string | undefined)[] = [];
    const save = guarded(g, async (then?: string) => {
      seen.push(then);
      return false;
    });
    await save('split');
    await save();
    expect(seen).toEqual(['split', undefined]);
  });
});
