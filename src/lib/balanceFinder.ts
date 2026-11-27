// Free, on-phone read of a bank / e-wallet balance screenshot: which provider, and the balance.
import { detectProvider, type Provider } from './banks';

export interface BalanceGuess {
  provider: Provider | null;
  /** Cents, or null when no amount was found. */
  balance: number | null;
  /** high = found next to a "balance" word; low = largest RM amount on screen. */
  confidence: 'high' | 'low' | 'none';
}

const LABEL = /\b(?:available\s*balance|current\s*balance|total\s*balance|account\s*balance|ledger\s*balance|baki(?:\s*tersedia|\s*semasa)?|balance|wallet\s*balance|my\s*balance|total\s*assets)\b/i;
// "RM 1,234.56", "RM1234.5", "MYR 12.00" — the sign is ignored (balances are read as shown).
// The number must follow RM / MYR, so a date ("as at 24 Nov") or an account number on the same line is never taken.
const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d.,:/])`;
const CUR_AMOUNT = new RegExp(String.raw`\b(?:RM|MYR)\s*-?\s*` + NUM, 'gi');
// A line that is only a number with cents ("8,020.15": big balance text without "RM").
const BARE = /^\s*-?\s*\d{1,3}(?:,\d{3})*\.\d{2}\s*$/;
const BARE_AMOUNT = new RegExp(String.raw`^\s*-?\s*` + NUM, 'g');

function amountsIn(line: string, needCurrency: boolean): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(needCurrency ? CUR_AMOUNT : BARE_AMOUNT)) {
    const raw = m[1].replace(/,/g, '');
    // Skip things that look like account numbers, years or times.
    if (!raw.includes('.') && raw.length > 7) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) out.push(Math.round(n * 100));
  }
  return out;
}

export function findBalance(lines: string[]): BalanceGuess {
  const text = lines.join('\n');
  // Strict: a "GRAB" or "Shopee" row in a bank's transaction list must not make it a wallet screenshot.
  const provider = detectProvider(text, { strict: true });
  // 1) A "balance" label with an amount on the same line or the next two lines.
  for (let i = 0; i < lines.length; i++) {
    if (!LABEL.test(lines[i])) continue;
    for (let j = i; j < Math.min(lines.length, i + 3); j++) {
      // An amount with RM, or a line that is only a number with cents (big balance text without "RM").
      const pick = amountsIn(lines[j], true);
      if (pick.length) return { provider, balance: pick[0], confidence: 'high' };
      if (j > i && BARE.test(lines[j])) return { provider, balance: amountsIn(lines[j], false)[0], confidence: 'high' };
    }
  }
  // 2) Otherwise the largest RM amount on screen.
  const all = lines.flatMap((l) => amountsIn(l, true));
  if (all.length) return { provider, balance: Math.max(...all), confidence: 'low' };
  return { provider, balance: null, confidence: 'none' };
}

/** Prompt for the AI fallback. */
export const BALANCE_PROMPT = `This is a screenshot of a Malaysian bank, e-wallet or investment app.
Return ONLY JSON: {"provider": string|null, "account_name": string|null, "balance": number|null, "currency": string|null}
- provider: the bank / e-wallet / platform name as shown (e.g. "Maybank", "Touch 'n Go eWallet", "GXBank", "ASNB").
- account_name: the account's own label if shown (e.g. "Savings Account-i"), else null.
- balance: the main available / current balance as a plain number in that currency (no commas, no currency sign). If several accounts are shown, use the total or the first account.
- currency: ISO code, usually "MYR".`;

export function readBalanceReply(raw: unknown): { provider: string | null; accountName: string | null; balance: number | null } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const digits = typeof o.balance === 'string' ? o.balance.replace(/[^0-9.\-]/g, '') : '';
  // A reply like "N/A" or "not shown" has no digits: that is "not found", never RM0.00.
  const n = typeof o.balance === 'number' ? o.balance : /\d/.test(digits) ? Number(digits) : NaN;
  return { provider: s(o.provider), accountName: s(o.account_name), balance: Number.isFinite(n) ? Math.round(Math.abs(n) * 100) : null };
}
