// AI usage bookkeeping and fallback rules. Pure code, unit-tested.
//  - imageKey: a fingerprint of the prepared image, so the same image is never paid for twice.
//  - isLimitError: when the next AI provider should be tried instead.
//  - bumpUsage / readRateLimit: today's count per provider and what the provider says is left.

export type Provider = 'deepseek' | 'gemini' | 'groq';

/** An AI failure that remembers the provider and HTTP status, so callers can decide to switch. */
export class AiError extends Error {
  provider: Provider;
  status?: number;
  constructor(message: string, provider: Provider, status?: number) {
    super(message);
    this.name = 'AiError';
    this.provider = provider;
    this.status = status;
  }
}

/**
 * True when another provider could do this scan: the free limit was hit (429), the DeepSeek balance is
 * empty (402), or the service is down (5xx). A bad key, bad image or no internet does not switch.
 */
export function isLimitError(e: unknown): boolean {
  const s = e instanceof AiError ? e.status : undefined;
  return s === 429 || s === 402 || (s !== undefined && s >= 500);
}

/** Providers to try, in order: the chosen one first, then the free ones, DeepSeek (paid) last. */
export function fallbackOrder(primary: Provider, hasKey: (p: Provider) => boolean, autoSwitch: boolean): Provider[] {
  if (!autoSwitch) return [primary];
  const order: Provider[] = ['groq', 'gemini', 'deepseek'];
  return [primary, ...order.filter((p) => p !== primary && hasKey(p))];
}

/** 64-bit-ish fingerprint (two FNV-1a passes + length) of a base64 image. Not for security. */
export function imageKey(base64: string, kind: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < base64.length; i++) {
    const c = base64.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return `${kind}:${base64.length.toString(36)}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** What the provider's reply headers say is left (only Groq sends these). */
export interface RateLimit {
  limit: number;
  remaining: number;
  reset: string | null; // e.g. "2m59.56s"
  at: string; // ISO time the numbers were read
}

export interface Usage {
  date: string; // YYYY-MM-DD the count is for
  count: number; // AI reads today
  limitHitAt: string | null; // ISO time a limit error came back today
  requests: RateLimit | null; // requests per day (Groq)
}

export const emptyUsage = (date: string): Usage => ({ date, count: 0, limitHitAt: null, requests: null });

/** Parses a stored usage value; a new day starts again from zero. */
export function readUsage(raw: string | null, date: string): Usage {
  try {
    const u = raw ? (JSON.parse(raw) as Partial<Usage>) : null;
    if (!u || u.date !== date) return { ...emptyUsage(date), requests: u?.requests ?? null };
    return { date, count: Number(u.count) || 0, limitHitAt: u.limitHitAt ?? null, requests: u.requests ?? null };
  } catch {
    return emptyUsage(date);
  }
}

/** One more AI call today; `limitHit` when it came back with a limit error. */
export function bumpUsage(u: Usage, ok: boolean, limitHit: boolean, now: string, requests: RateLimit | null): Usage {
  return {
    date: u.date,
    count: u.count + (ok ? 1 : 0),
    limitHitAt: limitHit ? now : u.limitHitAt,
    requests: requests ?? u.requests,
  };
}

/** Groq's x-ratelimit-*-requests headers (requests per day). null when absent. */
export function readRateLimit(get: (name: string) => string | null, now: string): RateLimit | null {
  const limit = Number(get('x-ratelimit-limit-requests'));
  const remaining = Number(get('x-ratelimit-remaining-requests'));
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0 || get('x-ratelimit-limit-requests') === null) return null;
  return { limit, remaining, reset: get('x-ratelimit-reset-requests'), at: now };
}
