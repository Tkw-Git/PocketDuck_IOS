// Groq provider (own key, called from the phone): request shape, reply handling, plain error messages.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { friendlyAiError } from './aiErrors';
import { DEFAULT_GROQ_MODEL, GROQ_URL, groqBody } from './groq';
import type { AiConfig } from '../services/ai';

vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null }));
vi.mock('../db/repo', () => ({ getSetting: async () => null }));

const { aiReady, runVision } = await import('../services/ai');

const cfg = (apiKey: string | null = 'gsk_test'): AiConfig => ({ provider: 'groq', model: DEFAULT_GROQ_MODEL, apiKey, shareMode: 'button', autoAdd: true });
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

afterEach(() => vi.unstubAllGlobals());

describe('Groq request', () => {
  it('sends prompt, phone text and image, and asks for JSON only', () => {
    const b = groqBody(DEFAULT_GROQ_MODEL, 'Read this receipt.', 'TOTAL 16.96', { base64: 'QUJD', mime: 'image/jpeg' });
    expect(b.model).toBe('qwen/qwen3.8-27b');
    expect(b.temperature).toBe(0);
    expect(b.response_format).toEqual({ type: 'json_object' });
    const [text, image] = b.messages[0].content;
    expect(text).toMatchObject({ type: 'text' });
    expect((text as { text: string }).text).toContain('TOTAL 16.96');
    expect(image).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } });
  });

  it('calls Groq directly with the key from the phone', async () => {
    const fetch = vi.fn().mockResolvedValue(reply(200, { choices: [{ message: { content: '{"kind":"receipt"}' } }] }));
    vi.stubGlobal('fetch', fetch);
    expect(await runVision(cfg(), 'p', 'QUJD', 'image/jpeg', 'TOTAL 1.00')).toBe('{"kind":"receipt"}');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(GROQ_URL);
    expect(init.headers.Authorization).toBe('Bearer gsk_test');
    expect(JSON.parse(init.body).response_format).toEqual({ type: 'json_object' });
  });

  it('turns a rejected key into a plain message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(401, { error: { message: 'Invalid API Key' } })));
    await expect(runVision(cfg(), 'p', 'x', 'image/jpeg')).rejects.toThrow(/Groq rejected your key/);
  });

  it('asks for a key until one is saved', () => {
    expect(aiReady(cfg(null))).toMatch(/Groq API key/);
    expect(aiReady(cfg())).toBeNull();
  });
});

describe('Groq errors', () => {
  it('are plain and say what to do', () => {
    expect(friendlyAiError({ provider: 'groq', status: 401 })).toMatch(/rejected your key/);
    expect(friendlyAiError({ provider: 'groq', status: 429 })).toMatch(/Wait a minute/);
    expect(friendlyAiError({ provider: 'groq', status: 413 })).toMatch(/too large/);
    expect(friendlyAiError({ provider: 'groq', status: 404, message: 'The model `x` does not exist' })).toMatch(/model name was not found/);
    expect(friendlyAiError({ provider: 'groq', status: 400, message: 'json_validate_failed' })).toMatch(/Try again/);
    expect(friendlyAiError({ provider: 'groq', status: 503 })).toMatch(/busy/);
  });
});
