// Scan extraction: prompt text, JSON parsing, validation and conversion to draft transactions.
import { toCents, type Cents } from './money';
import { normaliseDate } from './dates';
import { merchantKey, prettyMerchant } from './merchant';

export type ScanKind = 'receipt' | 'screenshot';

export interface ReceiptItem {
  name: string;
  qty: number;
  amount: number; // line total
}

export interface ReceiptExtract {
  kind: 'receipt';
  merchant: string | null;
  date: string | null;
  time: string | null;
  currency: string | null;
  items: ReceiptItem[];
  subtotal: number | null;
  service_charge: number | null;
  tax: number | null;
  discount: number | null;
  total: number | null;
  payment_method: string | null;
  category_id: string | null;
}

export interface ScreenshotTxn {
  merchant: string | null;
  amount: number | null;
  direction: 'in' | 'out' | null;
  date: string | null;
  time: string | null;
  method: string | null;
  category_id: string | null;
}

export interface ScreenshotExtract {
  kind: 'screenshot';
  source_app: string | null;
  transactions: ScreenshotTxn[];
}

export type Extract = ReceiptExtract | ScreenshotExtract;

export interface CategoryHint {
  id: string;
  name: string;
  kind: 'expense' | 'income';
}

/** Our own prompt. The model must return JSON only. */
export function buildPrompt(kind: ScanKind | 'auto', categories: CategoryHint[], today: string): string {
  const cats = categories.map((c) => `${c.id}=${c.name} (${c.kind})`).join('; ');
  return [
    'You read Malaysian receipts and e-wallet / bank app screenshots and return structured data.',
    `Today is ${today}. Default currency is MYR (RM).`,
    'Reply with ONE JSON object and nothing else: no markdown, no commentary.',
    'Rules:',
    '- Use null when a value is not printed or you are unsure. Never guess.',
    '- All amounts are positive numbers without currency symbols. Use "direction" for money in or out.',
    '- Dates as YYYY-MM-DD, times as HH:MM (24h). If a year is missing, assume the most recent past date.',
    `- category_id must be one of these ids or null, never invent one: ${cats}`,
    '',
    kind === 'screenshot'
      ? ''
      : 'If the image is a printed or e-receipt, return:\n' +
        '{"kind":"receipt","merchant":str,"date":str,"time":str,"currency":str,"items":[{"name":str,"qty":num,"amount":num}],' +
        '"subtotal":num,"service_charge":num,"tax":num,"discount":num,"total":num,"payment_method":str,"category_id":str}\n' +
        '- items[].amount is the LINE TOTAL (qty x unit price). "2 x Nasi Lemak 5.50 11.00" -> qty 2, amount 11.00.\n' +
        '- service_charge is the service charge (often 10%), tax is SST (often 6% or 8%). discount covers vouchers / promos.\n' +
        '- total is the final amount paid. Skip rounding adjustment, change and cash tendered lines.',
    kind === 'receipt'
      ? ''
      : 'If the image is a transaction history screenshot (Touch n Go, GrabPay, ShopeePay, Boost, MAE, CIMB, bank app), return:\n' +
        '{"kind":"screenshot","source_app":str,"transactions":[{"merchant":str,"amount":num,"direction":"in"|"out",' +
        '"date":str,"time":str,"method":str,"category_id":str}]}\n' +
        '- One entry per visible transaction row. Skip balance, total and header rows.\n' +
        '- Reload / top-up from a bank and transfers received are "in". Payments are "out".\n' +
        '- method is the payment rail shown, e.g. "DuitNow QR", "RFID Payment", "eWallet".',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Pull the first JSON object out of a model reply (tolerates ```json fences). */
export function parseModelJson(reply: string): unknown {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = (fenced ? fenced[1] : reply).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply was not valid JSON');
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('Model reply was not valid JSON');
  }
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? Math.abs(n) : null;
};
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function normaliseExtract(raw: unknown, allowedCategoryIds: Set<string>): Extract {
  const o = (raw ?? {}) as Record<string, unknown>;
  const cat = (v: unknown) => {
    const s = str(v);
    return s && allowedCategoryIds.has(s) ? s : null;
  };
  if (o.kind === 'screenshot' || Array.isArray(o.transactions)) {
    const list = Array.isArray(o.transactions) ? o.transactions : [];
    return {
      kind: 'screenshot',
      source_app: str(o.source_app),
      transactions: list.map((t: any) => ({
        merchant: str(t?.merchant),
        amount: num(t?.amount),
        direction: t?.direction === 'in' ? 'in' : t?.direction === 'out' ? 'out' : null,
        date: normaliseDate(str(t?.date)),
        time: str(t?.time),
        method: str(t?.method),
        category_id: cat(t?.category_id),
      })),
    };
  }
  const items = Array.isArray(o.items) ? o.items : [];
  return {
    kind: 'receipt',
    merchant: str(o.merchant),
    date: normaliseDate(str(o.date)),
    time: str(o.time),
    currency: str(o.currency),
    items: items
      .map((i: any) => ({ name: str(i?.name) ?? '', qty: num(i?.qty) ?? 1, amount: num(i?.amount) ?? 0 }))
      .filter((i) => i.name || i.amount),
    subtotal: num(o.subtotal),
    service_charge: num(o.service_charge),
    tax: num(o.tax),
    discount: num(o.discount),
    total: num(o.total),
    payment_method: str(o.payment_method),
    category_id: cat(o.category_id),
  };
}

export interface ReceiptCheck {
  ok: boolean;
  computed: Cents;
  total: Cents;
  diff: Cents;
  message: string | null;
}

/** items + service + tax - discount should be within RM0.10 of the total (rounding adjustment). */
export function checkReceipt(r: ReceiptExtract): ReceiptCheck {
  const total = toCents(r.total ?? 0);
  const itemsSum = r.items.reduce((s, i) => s + toCents(i.amount), 0);
  const base = r.subtotal !== null ? toCents(r.subtotal) : itemsSum;
  const computed = base + toCents(r.service_charge ?? 0) + toCents(r.tax ?? 0) - toCents(r.discount ?? 0);
  const diff = total - computed;
  if (!total) return { ok: false, computed, total, diff, message: 'Total not found — please enter it.' };
  if (r.items.length && r.subtotal !== null && Math.abs(itemsSum - toCents(r.subtotal)) > 10)
    return { ok: false, computed, total, diff, message: 'Line items do not add up to the subtotal. Check the items.' };
  if (Math.abs(diff) > 10)
    return { ok: false, computed, total, diff, message: 'Subtotal + service + tax − discount does not match the total.' };
  return { ok: true, computed, total, diff, message: null };
}

export interface DraftTxn {
  type: 'expense' | 'income';
  amount: Cents;
  date: string;
  time: string | null;
  merchant: string;
  merchantKey: string;
  categoryId: string | null;
  note: string | null;
  method: string | null;
}

export function draftsFromExtract(e: Extract, fallbackDate: string, memory: Map<string, string>): DraftTxn[] {
  const pickCat = (key: string, suggested: string | null) => memory.get(key) ?? suggested;
  if (e.kind === 'receipt') {
    const merchant = prettyMerchant(e.merchant ?? 'Receipt');
    const key = merchantKey(merchant);
    return [
      {
        type: 'expense',
        amount: toCents(e.total ?? 0),
        date: e.date ?? fallbackDate,
        time: e.time,
        merchant,
        merchantKey: key,
        categoryId: pickCat(key, e.category_id),
        note: e.items.length ? e.items.map((i) => (i.qty > 1 ? `${i.qty}x ${i.name}` : i.name)).join(', ').slice(0, 200) : null,
        method: e.payment_method,
      },
    ];
  }
  return e.transactions
    .filter((t) => t.amount && t.amount > 0)
    .map((t) => {
      const merchant = prettyMerchant(t.merchant ?? 'Unknown');
      const key = merchantKey(merchant);
      return {
        type: t.direction === 'in' ? 'income' : 'expense',
        amount: toCents(t.amount),
        date: t.date ?? fallbackDate,
        time: t.time,
        merchant,
        merchantKey: key,
        categoryId: pickCat(key, t.category_id),
        note: null,
        method: t.method,
      } as DraftTxn;
    });
}

export interface ExistingTxn {
  id: string;
  amount: Cents;
  date: string;
  merchantKey: string;
  time?: string | null;
}

/** Same amount, same day, and same merchant (or either merchant unknown) counts as a likely duplicate. */
export function findDuplicate(d: DraftTxn, existing: ExistingTxn[]): string | null {
  for (const x of existing) {
    if (x.amount !== d.amount || x.date !== d.date) continue;
    if (d.time && x.time && d.time !== x.time) continue;
    if (!x.merchantKey || !d.merchantKey || x.merchantKey === d.merchantKey) return x.id;
  }
  return null;
}
