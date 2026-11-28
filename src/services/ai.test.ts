// Gemini (own key): falls back to a model the key can use when Google gives it no free quota.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiConfig } from './ai';

vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null }));
vi.mock('../db/repo', () => ({ getSetting: async () => null, setSetting: async () => {} }));

const { runVision, runVisionReply, geminiShouldFallback } = await import('./ai');

const cfg = (model: string): AiConfig => ({ provider: 'gemini', model, apiKey: 'test', shareMode: 'button', autoAdd: true });
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
const ok = reply(200, { candidates: [{ content: { parts: [{ text: '{"kind":"receipt"}' }] } }] });
const noQuota = reply(429, { error: { message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: gemini-3.5-flash' } });

afterEach(() => vi.unstubAllGlobals());

const modelOf = (call: unknown[]) => String(call[0]).match(/models\/([^:]+):/)![1];

describe('Gemini model fallback', () => {
  it('tries the next model when the key has zero free quota', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(noQuota).mockResolvedValueOnce(ok);
    vi.stubGlobal('fetch', fetch);
    expect(await runVision(cfg('gemini-flash-latest'), 'p', 'x', 'image/jpeg')).toBe('{"kind":"receipt"}');
    expect(fetch.mock.calls.map(modelOf)).toEqual(['gemini-flash-latest', 'gemini-2.5-flash']);
  });

  it('does not switch model on an ordinary rate limit', async () => {
    const fetch = vi.fn().mockResolvedValue(reply(429, { error: { message: 'Resource has been exhausted (e.g. check quota).' } }));
    vi.stubGlobal('fetch', fetch);
    await expect(runVision(cfg('gemini-2.5-flash'), 'p', 'x', 'image/jpeg')).rejects.toThrow(/Wait a minute/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('explains zero quota when no model works', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(noQuota));
    await expect(runVision(cfg(''), 'p', 'x', 'image/jpeg')).rejects.toThrow(/no free use of this model/);
  });

  it('only falls back on 404 or limit 0', () => {
    expect(geminiShouldFallback(404, '')).toBe(true);
    expect(geminiShouldFallback(429, 'limit: 0')).toBe(true);
    expect(geminiShouldFallback(429, 'limit: 10')).toBe(false);
    expect(geminiShouldFallback(400, 'API key not valid')).toBe(false);
  });
});

describe('switching provider on a limit', () => {
  const groqOk = reply(200, { choices: [{ message: { content: '{"kind":"screenshot"}' } }] });
  const withBackup = (): AiConfig => ({ ...cfg('gemini-2.5-flash'), backups: [{ provider: 'groq', model: 'm', apiKey: 'k' }] });

  it('uses the next key when the first one hits its limit', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply(429, { error: { message: 'Resource has been exhausted' } })).mockResolvedValueOnce(groqOk);
    vi.stubGlobal('fetch', fetch);
    const r = await runVisionReply(withBackup(), 'p', 'x', 'image/jpeg');
    expect(r).toEqual({ text: '{"kind":"screenshot"}', provider: 'groq', switchedFrom: ['gemini'] });
  });

  it('does not switch on a bad key', async () => {
    const fetch = vi.fn().mockResolvedValue(reply(400, { error: { message: 'API key not valid' } }));
    vi.stubGlobal('fetch', fetch);
    await expect(runVisionReply(withBackup(), 'p', 'x', 'image/jpeg')).rejects.toThrow(/rejected your Gemini key/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('says so when every key is at its limit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(429, { error: { message: 'slow down' } })));
    await expect(runVisionReply(withBackup(), 'p', 'x', 'image/jpeg')).rejects.toThrow(/All your AI keys are at their limit/);
  });
});
