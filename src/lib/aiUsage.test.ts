import { describe, expect, it } from 'vitest';
import { AiError, bumpUsage, fallbackOrder, imageKey, isLimitError, readRateLimit, readUsage } from './aiUsage';

describe('isLimitError', () => {
  it('switches on limits, empty balance and outages only', () => {
    expect(isLimitError(new AiError('x', 'groq', 429))).toBe(true);
    expect(isLimitError(new AiError('x', 'deepseek', 402))).toBe(true);
    expect(isLimitError(new AiError('x', 'gemini', 503))).toBe(true);
    expect(isLimitError(new AiError('x', 'groq', 401))).toBe(false);
    expect(isLimitError(new AiError('x', 'groq'))).toBe(false); // no internet
    expect(isLimitError(new Error('x'))).toBe(false);
  });
});

describe('fallbackOrder', () => {
  it('puts the chosen one first, then free ones with a key, DeepSeek last', () => {
    expect(fallbackOrder('deepseek', () => true, true)).toEqual(['deepseek', 'groq', 'gemini']);
    expect(fallbackOrder('gemini', () => true, true)).toEqual(['gemini', 'groq', 'deepseek']);
    expect(fallbackOrder('groq', (p) => p === 'deepseek', true)).toEqual(['groq', 'deepseek']);
    expect(fallbackOrder('groq', () => true, false)).toEqual(['groq']);
  });
});

describe('imageKey', () => {
  it('is stable for the same image and differs for another image or kind', () => {
    const a = 'QUJD'.repeat(5000);
    expect(imageKey(a, 'auto')).toBe(imageKey(a, 'auto'));
    expect(imageKey(a, 'auto')).not.toBe(imageKey(a + 'x', 'auto'));
    expect(imageKey(a, 'auto')).not.toBe(imageKey(a, 'receipt'));
  });
});

describe('usage', () => {
  it('counts today and starts again tomorrow, keeping the last provider count', () => {
    const rl = { limit: 1000, remaining: 990, reset: '1h', at: '2026-11-28T01:00:00Z' };
    let u = readUsage(null, '2026-11-28');
    u = bumpUsage(u, true, false, '2026-11-28T01:00:00Z', rl);
    u = bumpUsage(u, false, true, '2026-11-28T02:00:00Z', null);
    expect(u).toEqual({ date: '2026-11-28', count: 1, limitHitAt: '2026-11-28T02:00:00Z', requests: rl });
    const next = readUsage(JSON.stringify(u), '2026-11-29');
    expect(next.count).toBe(0);
    expect(next.limitHitAt).toBeNull();
    expect(next.requests).toEqual(rl);
    expect(readUsage('not json', '2026-11-29').count).toBe(0);
  });

  it("reads Groq's request headers", () => {
    const h: Record<string, string> = { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': '998', 'x-ratelimit-reset-requests': '2m' };
    expect(readRateLimit((n) => h[n] ?? null, 't')).toEqual({ limit: 1000, remaining: 998, reset: '2m', at: 't' });
    expect(readRateLimit(() => null, 't')).toBeNull();
  });
});
