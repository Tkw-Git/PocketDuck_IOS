// Turns a bank / e-wallet notification into a draft transaction (pure, unit-tested).
// Rules are general on purpose: Tkw's real notification texts (Settings → Bank notifications → Recent) tune them.
import { toISODate } from './dates';

export type NotifKind = 'expense' | 'income' | 'reload';

export interface ParsedNotif {
  kind: NotifKind;
  amount: number; // sen
  merchant: string;
}

const OTP = /\b(OTP|TAC|one[- ]time (?:password|pin)|verification code|kod pengesahan|security code)\b/i;
const PROMO = /\b(promo|voucher|win|offer|deal|sale|save up to|up to|discount|giveaway|reward points?)\b/i;
const AMOUNT = /(?:RM|MYR)\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i;
const RELOAD = /\b(reload(?:ed)?|top[- ]?up|tambah nilai)\b/i;
// "Cashback" alone also appears in promos, so it only counts as money in when nothing says it's an offer.
const IN_STRONG = /\b(received|receive|credited|incoming|refund(?:ed)?|terima|diterima|masuk|you got|deposited)\b/i;
const IN = /\b(received|receive|credited|incoming|refund(?:ed)?|cash ?back|terima|diterima|masuk|you got|deposited)\b/i;
const OUT_STRONG = /\b(paid|spent|debited|deducted|charged|purchase[ds]?|bayaran|dibayar|pembayaran)\b/i;
const OUT = /\b(payment|transferred|sent|transfer(?:red)? to|withdraw(?:al|n)?|transaction)\b/i;

const MERCHANT_OUT = /\b(?:at|to|kepada|di|for)\s+([^\n.]+?)(?=\s+(?:on|at|via|using|pada|with|from|ref|berjaya|successful|is successful|was successful)\b|[.\n(]|\s+-\s|$)/i;
const MERCHANT_IN = /\b(?:from|daripada|dari)\s+([^\n.]+?)(?=\s+(?:on|via|to|ke|into|ref)\b|[.\n(]|\s+-\s|$)/i;

function cleanMerchant(s: string): string {
  return s
    .replace(AMOUNT, '')
    .replace(/\b(your|the|account|acct|a\/c)\b.*$/i, (m) => (m.length > 20 ? '' : m))
    .replace(/[*:]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 60);
}

export function parseNotification(title: string, text: string): ParsedNotif | null {
  const body = `${title ?? ''}\n${text ?? ''}`;
  if (OTP.test(body)) return null;
  const m = AMOUNT.exec(body);
  if (!m) return null;
  const amount = Math.round(Number(m[1].replace(/,/g, '')) * 100);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  let kind: NotifKind | null = null;
  if (RELOAD.test(body)) kind = 'reload';
  else if (IN.test(body) && !OUT_STRONG.test(body)) kind = 'income';
  else if (OUT_STRONG.test(body) || OUT.test(body)) kind = 'expense';
  if (!kind) return null;
  // Marketing: money words without a real transaction verb.
  if (PROMO.test(body) && !OUT_STRONG.test(body) && !IN_STRONG.test(body) && kind !== 'reload') return null;

  const pick = kind === 'income' ? MERCHANT_IN.exec(body) : MERCHANT_OUT.exec(body);
  let merchant = pick ? cleanMerchant(pick[1]) : '';
  if (/^(you|your|me)\b/i.test(merchant)) merchant = '';
  if (!merchant && kind === 'reload') merchant = 'Reload';
  return { kind, amount, merchant };
}

/** Local date and HH:MM for a notification time. */
export function whenOf(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  return { date: toISODate(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` };
}

export interface PairCandidate {
  id: string;
  kind: NotifKind;
  amount: number;
  accountId: string | null;
  postedAt: number;
}

/**
 * Money that leaves one of your accounts and arrives in another (Maybank → TNG reload) shows up as two
 * notifications. Pair an outgoing one with an incoming/reload one of the same amount from a different
 * account within 10 minutes, so it becomes one transfer instead of a fake expense and income.
 */
export function findTransferPair(item: PairCandidate, others: PairCandidate[]): PairCandidate | null {
  if (!item.accountId) return null;
  const out = item.kind === 'expense';
  const match = others
    .filter(
      (o) =>
        o.id !== item.id &&
        o.accountId &&
        o.accountId !== item.accountId &&
        o.amount === item.amount &&
        Math.abs(o.postedAt - item.postedAt) <= 10 * 60_000 &&
        (out ? o.kind === 'reload' || o.kind === 'income' : o.kind === 'expense'),
    )
    .sort((a, b) => Math.abs(a.postedAt - item.postedAt) - Math.abs(b.postedAt - item.postedAt));
  return match[0] ?? null;
}
