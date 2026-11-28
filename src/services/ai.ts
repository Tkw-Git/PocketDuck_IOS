// Image (+ on-phone OCR text) -> structured JSON. Three providers, each with the user's own key,
// called directly from the phone:
//  - "deepseek": DeepSeek key (paid per use).
//  - "gemini":   Google AI Studio key (free tier).
//  - "groq":     Groq key (free tier).
// When the chosen one hits its limit (or its balance is empty), the next provider that has a key is tried.
// Keys live in SecureStore only: never in SQLite, backups or the code.
import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { getSetting, setSetting } from '../db/repo';
import { friendlyAiError } from '../lib/aiErrors';
import { AiError, bumpUsage, fallbackOrder, isLimitError, readRateLimit, readUsage, type RateLimit, type Usage } from '../lib/aiUsage';
import { today } from '../lib/dates';
import { DEEPSEEK_URL, DEFAULT_DEEPSEEK_MODEL, deepseekBody, deepseekReplyText } from '../lib/deepseek';
import { DEFAULT_GROQ_MODEL, GROQ_URL, groqBody } from '../lib/groq';

export type AiProvider = 'deepseek' | 'gemini' | 'groq';
/** What happens after the phone has read a shared or scanned image. */
export type ShareMode = 'button' | 'always' | 'ocr';
export const PROVIDERS: AiProvider[] = ['deepseek', 'gemini', 'groq'];

/** fetch that turns a network failure into a plain message. */
async function post(url: string, init: RequestInit, provider: AiProvider): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new AiError(friendlyAiError({ provider }), provider);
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

/** One provider ready to call. */
export interface AiTarget {
  provider: AiProvider;
  model: string;
  apiKey: string | null;
}

export interface AiConfig extends AiTarget {
  shareMode: ShareMode;
  autoAdd: boolean;
  /** Other providers with a key, tried in order when this one hits its limit. Empty when switching is off. */
  backups?: AiTarget[];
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
  const [provider, geminiModel, deepseekModel, groqModel, shareMode, autoAdd, autoSwitch] = await Promise.all([
    getSetting(db, 'ai_provider'),
    getSetting(db, 'ai_model'),
    getSetting(db, 'deepseek_model'),
    getSetting(db, 'groq_model'),
    getSetting(db, 'share_mode'),
    getSetting(db, 'auto_add_when_sure'),
    getSetting(db, 'ai_auto_switch'),
  ]);
  const keys = Object.fromEntries(await Promise.all(PROVIDERS.map(async (x) => [x, await secret(keyNameFor(x))] as const))) as Record<AiProvider, string | null>;
  const modelOf = (x: AiProvider) =>
    x === 'deepseek' ? deepseekModel || DEFAULT_DEEPSEEK_MODEL : x === 'groq' ? groqModel || DEFAULT_GROQ_MODEL : geminiModel || DEFAULT_MODEL;
  // DeepSeek Flash is the default. "worker" (the old server option, which used Groq) now means Groq with your own key.
  const p: AiProvider = provider === 'gemini' || provider === 'groq' ? provider : provider === 'worker' ? 'groq' : 'deepseek';
  const order = fallbackOrder(p, (x) => !!keys[x], autoSwitch !== '0');
  return {
    provider: p,
    model: modelOf(p),
    apiKey: keys[p],
    shareMode: shareMode === 'always' || shareMode === 'ocr' ? shareMode : 'button',
    autoAdd: autoAdd !== '0', // on by default
    backups: order.slice(1).map((x) => ({ provider: x, model: modelOf(x), apiKey: keys[x] })),
  };
}

/** null when AI can run, otherwise what the user has to set up. A backup key is enough. */
export function aiReady(c: AiConfig): string | null {
  if (c.apiKey || c.backups?.some((b) => b.apiKey)) return null;
  if (c.provider === 'groq') return 'Add your Groq API key in Settings → AI (free at console.groq.com).';
  if (c.provider === 'deepseek') return 'Add your DeepSeek API key in Settings → AI (platform.deepseek.com).';
  return 'Add your Gemini API key in Settings → AI (free at aistudio.google.com).';
}

export const providerName = (p: AiProvider) => (p === 'deepseek' ? 'DeepSeek' : p === 'gemini' ? 'Gemini' : 'Groq');

const withOcr = (prompt: string, ocrText: string | null) =>
  ocrText?.trim() ? `${prompt}\n\nText read from the image on the phone (may contain mistakes; the image is the source of truth):\n"""\n${ocrText.trim().slice(0, 12000)}\n"""` : prompt;

/** One call to one provider. Throws AiError (with the HTTP status) on failure. */
async function runOne(c: AiTarget, prompt: string, imageBase64: string, mime: string, ocrText: string | null): Promise<{ text: string; requests: RateLimit | null }> {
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
    const requests = groq && res.headers?.get ? readRateLimit((n) => res.headers.get(n), new Date().toISOString()) : null;
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new AiError(friendlyAiError({ provider: c.provider, status: res.status, message: j?.error?.message }), c.provider, res.status);
    const text = deepseekReplyText(j);
    if (!text) throw new AiError(`${providerName(c.provider)} sent an empty reply. Try again.`, c.provider);
    return { text, requests };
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
    throw new AiError(friendlyAiError({ provider: 'gemini', status: res.status, message }), 'gemini', res.status);
  }
  const parts: { text?: string }[] = j?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('');
  if (!text) throw new AiError(j?.promptFeedback?.blockReason ? `Blocked: ${j.promptFeedback.blockReason}` : 'Empty reply from model', 'gemini');
  return { text, requests: null };
}

// ---------- usage per provider (Settings → AI shows it) ----------
const usageKey = (p: AiProvider) => `ai_usage_${p}`;

export async function loadUsage(db: SQLiteDatabase, p: AiProvider): Promise<Usage> {
  return readUsage(await getSetting(db, usageKey(p)), today());
}

async function recordUsage(db: SQLiteDatabase | undefined, p: AiProvider, ok: boolean, limitHit: boolean, requests: RateLimit | null) {
  if (!db) return;
  try {
    const u = await loadUsage(db, p);
    await setSetting(db, usageKey(p), JSON.stringify(bumpUsage(u, ok, limitHit, new Date().toISOString(), requests)));
  } catch {
    // usage is only for display; never fail a scan over it
  }
}

export interface VisionReply {
  text: string;
  provider: AiProvider; // the one that answered
  switchedFrom: AiProvider[]; // ones that had hit their limit first
}

/**
 * Raw text reply from the model, trying backup providers when one hits its limit.
 * `ocrText` is the text the phone already read, if any. Pass `db` to count usage.
 */
export async function runVisionReply(c: AiConfig, prompt: string, imageBase64: string, mime: string, ocrText: string | null = null, db?: SQLiteDatabase): Promise<VisionReply> {
  // The chosen provider first (even without a key, so its "add your key" message shows), then backups with a key.
  const withKey = [c, ...(c.backups ?? [])].filter((t) => t.apiKey);
  const tries = withKey.length ? withKey : [c];
  const switchedFrom: AiProvider[] = [];
  let last: unknown = null;
  for (let i = 0; i < tries.length; i++) {
    const t = tries[i];
    try {
      const r = await runOne(t, prompt, imageBase64, mime, ocrText);
      await recordUsage(db, t.provider, true, false, r.requests);
      return { text: r.text, provider: t.provider, switchedFrom };
    } catch (e) {
      const limit = isLimitError(e);
      const status = e instanceof AiError ? e.status : undefined;
      await recordUsage(db, t.provider, false, status === 429 || status === 402, null);
      last = e;
      if (!limit || i + 1 >= tries.length) break;
      switchedFrom.push(t.provider);
    }
  }
  if (switchedFrom.length && isLimitError(last)) {
    const names = [...switchedFrom, (last as AiError).provider].map(providerName).join(', ');
    throw new AiError(`All your AI keys are at their limit right now (${names}). Wait a while and try again, or save it for later.`, (last as AiError).provider, (last as AiError).status);
  }
  throw last instanceof Error ? last : new Error('AI could not read this image.');
}

/** Raw text reply (see runVisionReply). */
export async function runVision(c: AiConfig, prompt: string, imageBase64: string, mime: string, ocrText: string | null = null, db?: SQLiteDatabase): Promise<string> {
  return (await runVisionReply(c, prompt, imageBase64, mime, ocrText, db)).text;
}

/** DeepSeek account balance (it has no free tier). null when it can't be read. */
export async function deepseekBalance(apiKey: string): Promise<string | null> {
  try {
    const res = await fetch('https://api.deepseek.com/user/balance', { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } });
    if (!res.ok) return null;
    const j = await res.json();
    // One entry per currency (CNY, USD) in no fixed order: show the ones with money, or the first if all are empty.
    const all: { currency: string; total_balance: string }[] = Array.isArray(j?.balance_infos) ? j.balance_infos : [];
    const fmt = (b: { currency: string; total_balance: string }) =>
      `${b.currency === 'USD' ? 'US$' : b.currency === 'CNY' ? '¥' : `${b.currency} `}${Number(b.total_balance).toFixed(2)}`;
    const withMoney = all.filter((b) => Number(b.total_balance) > 0);
    return (withMoney.length ? withMoney : all.slice(0, 1)).map(fmt).join(' + ') || null;
  } catch {
    return null;
  }
}
