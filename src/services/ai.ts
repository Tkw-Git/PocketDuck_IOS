// Image (+ on-phone OCR text) -> structured JSON. Three providers, each with the user's own key,
// called directly from the phone:
//  - "deepseek": DeepSeek key (paid per use).
//  - "gemini":   Google AI Studio key (free tier).
//  - "groq":     Groq key (free tier).
// Keys live in SecureStore only: never in SQLite, backups or the code.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { getSetting } from '../db/repo';
import { friendlyAiError } from '../lib/aiErrors';
import { DEEPSEEK_URL, DEFAULT_DEEPSEEK_MODEL, deepseekBody, deepseekReplyText } from '../lib/deepseek';
import { DEFAULT_GROQ_MODEL, GROQ_URL, groqBody } from '../lib/groq';

export type AiProvider = 'deepseek' | 'gemini' | 'groq';
/** What happens after the phone has read a shared or scanned image. */
export type ShareMode = 'button' | 'always' | 'ocr';

/** fetch that turns a network failure into a plain message. */
async function post(url: string, init: RequestInit, provider: AiProvider): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error(friendlyAiError({ provider }));
  }
}

export const AI_KEY = 'gemini_api_key';
export const DEEPSEEK_KEY = 'deepseek_api_key';
export const GROQ_KEY = 'groq_api_key';
export const DEFAULT_MODEL = 'gemini-2.5-flash';
/** Tried in order when Google gives a key no free use of a model (429 "limit: 0") or the model is gone (404). */
export const GEMINI_FALLBACKS = ['gemini-2.5-flash', 'gemini-flash-lite-latest'];

/** True when trying another model could help: the model is gone, or this key has zero quota for it. */
export function geminiShouldFallback(status: number, message: string | undefined): boolean {
  return status === 404 || (status === 429 && /limit:\s*0\b/i.test(message ?? ''));
}
export { DEFAULT_DEEPSEEK_MODEL, DEFAULT_GROQ_MODEL };

export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string | null;
  shareMode: ShareMode;
  autoAdd: boolean;
}

/** SecureStore name of the API key for a provider. */
export const keyNameFor = (p: AiProvider) => (p === 'deepseek' ? DEEPSEEK_KEY : p === 'groq' ? GROQ_KEY : AI_KEY);

async function secret(name: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(name);
  } catch {
    return null; // SecureStore is unavailable on web
  }
}

export async function loadAiConfig(db: SQLiteDatabase): Promise<AiConfig> {
  const [provider, geminiModel, deepseekModel, groqModel, shareMode, autoAdd] = await Promise.all([
    getSetting(db, 'ai_provider'),
    getSetting(db, 'ai_model'),
    getSetting(db, 'deepseek_model'),
    getSetting(db, 'groq_model'),
    getSetting(db, 'share_mode'),
    getSetting(db, 'auto_add_when_sure'),
  ]);
  // DeepSeek Flash is the default. "worker" (the old server option, which used Groq) now means Groq with your own key.
  const p: AiProvider = provider === 'gemini' || provider === 'groq' ? provider : provider === 'worker' ? 'groq' : 'deepseek';
  return {
    provider: p,
    model: p === 'deepseek' ? deepseekModel || DEFAULT_DEEPSEEK_MODEL : p === 'groq' ? groqModel || DEFAULT_GROQ_MODEL : geminiModel || DEFAULT_MODEL,
    apiKey: await secret(keyNameFor(p)),
    shareMode: shareMode === 'always' || shareMode === 'ocr' ? shareMode : 'button',
    autoAdd: autoAdd !== '0', // on by default
  };
}

/** null when AI can run, otherwise what the user has to set up. */
export function aiReady(c: AiConfig): string | null {
  if (c.provider === 'groq') return c.apiKey ? null : 'Add your Groq API key in Settings → AI (free at console.groq.com).';
  if (c.provider === 'deepseek') return c.apiKey ? null : 'Add your DeepSeek API key in Settings → AI (platform.deepseek.com).';
  return c.apiKey ? null : 'Add your Gemini API key in Settings → AI (free at aistudio.google.com).';
}

export const providerName = (p: AiProvider) => (p === 'deepseek' ? 'DeepSeek' : p === 'gemini' ? 'Gemini' : 'Groq');

const withOcr = (prompt: string, ocrText: string | null) =>
  ocrText?.trim() ? `${prompt}\n\nText read from the image on the phone (may contain mistakes; the image is the source of truth):\n"""\n${ocrText.trim().slice(0, 12000)}\n"""` : prompt;

/** Returns the raw text reply from the model. `ocrText` is the text the phone already read, if any. */
export async function runVision(c: AiConfig, prompt: string, imageBase64: string, mime: string, ocrText: string | null = null): Promise<string> {
  if (c.provider === 'deepseek' || c.provider === 'groq') {
    // Both use the OpenAI-style chat API; the image goes in as a base64 data URL.
    const groq = c.provider === 'groq';
    const image = { base64: imageBase64, mime };
    const res = await post(
      groq ? GROQ_URL : DEEPSEEK_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey ?? ''}` },
        body: JSON.stringify(groq ? groqBody(c.model, prompt, ocrText, image) : deepseekBody(c.model, prompt, ocrText, image)),
      },
      c.provider,
    );
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(friendlyAiError({ provider: c.provider, status: res.status, message: j?.error?.message }));
    const text = deepseekReplyText(j);
    if (!text) throw new Error(`${providerName(c.provider)} sent an empty reply. Try again.`);
    return text;
  }
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: withOcr(prompt, ocrText) }, { inline_data: { mime_type: mime, data: imageBase64 } }] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  });
  const models = [...new Set([c.model.trim() || DEFAULT_MODEL, ...GEMINI_FALLBACKS])];
  let j: { error?: { message?: string }; candidates?: { content?: { parts?: { text?: string }[] } }[]; promptFeedback?: { blockReason?: string } } = {};
  for (let i = 0; ; i++) {
    const res = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(models[i])}:generateContent`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.apiKey ?? '' }, body },
      'gemini',
    );
    j = await res.json().catch(() => ({}));
    if (res.ok) break;
    const message: string | undefined = j?.error?.message;
    if (i + 1 < models.length && geminiShouldFallback(res.status, message)) continue;
    throw new Error(friendlyAiError({ provider: 'gemini', status: res.status, message }));
  }
  const parts: { text?: string }[] = j?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('');
  if (!text) throw new Error(j?.promptFeedback?.blockReason ? `Blocked: ${j.promptFeedback.blockReason}` : 'Empty reply from model');
  return text;
}
