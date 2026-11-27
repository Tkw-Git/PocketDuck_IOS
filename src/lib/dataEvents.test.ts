import { describe, expect, it } from 'vitest';
import { notifyDataChanged, onDataChanged } from './dataEvents';

describe('dataEvents', () => {
  it('calls listeners until they unsubscribe', () => {
    let a = 0;
    let b = 0;
    const offA = onDataChanged(() => a++);
    const offB = onDataChanged(() => b++);
    notifyDataChanged();
    offA();
    notifyDataChanged();
    offB();
    notifyDataChanged();
    expect([a, b]).toEqual([1, 2]);
  });

  it('keeps going when one listener throws', () => {
    let ok = 0;
    const off1 = onDataChanged(() => {
      throw new Error('boom');
    });
    const off2 = onDataChanged(() => ok++);
    expect(() => notifyDataChanged()).not.toThrow();
    expect(ok).toBe(1);
    off1();
    off2();
  });
});
