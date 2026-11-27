// Quick-add: turn one typed line ("lunch 12.50", "99 speedmart 23.40", "salary 3500 yesterday")
// into a draft transaction. Runs on the phone with no AI: merchant memory first, then keywords.
import { parseAmount } from './money';
import { addDays } from './dates';
import { merchantKey } from './merchant';

export type QuickDraft = {
  type: 'expense' | 'income';
  amount: number; // cents
  merchant: string;
  categoryId: string | null;
  /** Where the category came from: what you filed this shop under before, or a keyword guess. */
  categoryFrom: 'memory' | 'keyword' | null;
  date: string;
};

type Cat = { id: string; kind: 'expense' | 'income' };

// Keyword → default category id (see DEFAULT_CATEGORIES). Malay words included.
const KEYWORDS: [RegExp, string][] = [
  [/\b(salary|gaji|payroll)\b/, 'salary'],
  [/\b(bonus)\b/, 'bonus'],
  [/\b(refund|cashback|rebate)\b/, 'refund'],
  [/\b(dividend|interest|dividen)\b/, 'invest_income'],
  [/\b(freelance|side|commission|komisen)\b/, 'side'],
  [/\b(grab|taxi|indrive|maxim|e-?hailing)\b/, 'ehailing'],
  [/\b(petrol|minyak|fuel|shell|petronas|caltex|petron)\b/, 'petrol'],
  [/\b(toll|tol|parking|parkir|smart ?tag)\b/, 'toll_parking'],
  [/\b(lrt|mrt|bus|ktm|train|ets|transport)\b/, 'transport'],
  [/\b(breakfast|lunch|dinner|supper|brunch|coffee|kopi|teh|tea|makan|nasi|mamak|mee|roti|mcd|mcdonald|kfc|starbucks|zus|chagee|boba|food|restaurant|kopitiam|drinks?)\b/, 'food'],
  [/\b(grocer(y|ies)|speedmart|mydin|lotus|tesco|aeon|giant|jaya ?grocer|village ?grocer|econsave|pasar|market)\b/, 'groceries'],
  [/\b(shopee|lazada|taobao|tiktok ?shop|uniqlo|shopping|mr ?diy|ikea|watsons?|guardian)\b/, 'shopping'],
  [/\b(unifi|maxis|celcom|digi|umobile|yes|hotlink|phone ?bill|internet|wifi|top ?up|reload)\b/, 'telco'],
  [/\b(tnb|electric(ity)?|water|syabas|air|indah|iwk|bill|bil)\b/, 'bills'],
  [/\b(rent|sewa|rental|mortgage)\b/, 'housing'],
  [/\b(netflix|spotify|youtube|disney|icloud|subscription)\b/, 'subscriptions'],
  [/\b(movie|cinema|gsc|tgv|game|steam|concert|karaoke)\b/, 'entertainment'],
  [/\b(clinic|klinik|doctor|doktor|pharmacy|farmasi|medicine|ubat|dental|hospital)\b/, 'health'],
  [/\b(haircut|salon|barber|spa)\b/, 'personal'],
  [/\b(insurance|takaful|insurans)\b/, 'insurance'],
  [/\b(tuition|course|book|buku|school|sekolah|fees? sekolah)\b/, 'education'],
  [/\b(flight|airasia|hotel|agoda|booking|travel)\b/, 'travel'],
  [/\b(gift|hadiah|donation|derma|ang ?pow|duit raya|zakat)\b/, 'gifts'],
];
const INCOME = new Set(['salary', 'bonus', 'refund', 'invest_income', 'side']);

const NUMBER = /(?:rm|myr)?\s*\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|(?:rm|myr)?\s*\d+(?:[.,]\d{1,2})?/gi;

function titleCase(s: string) {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/**
 * Parse one quick-add line. Returns null when there is no amount.
 * - The amount is the last number (or the one after RM), so "99 speedmart 23.40" is RM 23.40 at "99 Speedmart".
 * - "yesterday" / "semalam" sets yesterday; "today" / "hari ini" is ignored.
 * - "+" in front, or an income word (salary, gaji, bonus, refund…), makes it income.
 */
export function parseQuickAdd(input: string, opts: { categories: Cat[]; memory: Map<string, string>; today: string }): QuickDraft | null {
  let text = ` ${input.trim()} `;
  if (!text.trim()) return null;

  let date = opts.today;
  if (/\s(yesterday|semalam|ytd)\s/i.test(text)) date = addDays(opts.today, -1);
  text = text.replace(/\s(yesterday|semalam|ytd|today|hari ini)\s/gi, ' ');

  const forceIncome = /^\s*\+/.test(text);
  text = text.replace(/^\s*[+-]/, ' ');

  const matches = [...text.matchAll(NUMBER)];
  if (!matches.length) return null;
  const rm = matches.find((m) => /^(rm|myr)/i.test(m[0].trim()));
  const pick = rm ?? matches[matches.length - 1];
  const amount = parseAmount(pick[0]);
  if (!amount) return null;

  const rest = (text.slice(0, pick.index) + ' ' + text.slice((pick.index ?? 0) + pick[0].length)).replace(/\s+/g, ' ').trim();
  const merchant = titleCase(rest);
  const lower = ` ${rest.toLowerCase()} `;
  const has = (id: string) => opts.categories.some((c) => c.id === id);

  // 1) What you filed this shop under before.
  const remembered = opts.memory.get(merchantKey(rest));
  const rememberedCat = remembered ? opts.categories.find((c) => c.id === remembered) : undefined;
  // 2) Keyword guess.
  const kw = KEYWORDS.find(([re, id]) => re.test(lower) && has(id))?.[1] ?? null;

  let type: 'expense' | 'income' = forceIncome || (kw && INCOME.has(kw)) ? 'income' : 'expense';
  if (rememberedCat && !forceIncome) type = rememberedCat.kind;

  let categoryId: string | null = null;
  let categoryFrom: QuickDraft['categoryFrom'] = null;
  if (rememberedCat && rememberedCat.kind === type) {
    categoryId = rememberedCat.id;
    categoryFrom = 'memory';
  } else if (kw && (INCOME.has(kw) ? 'income' : 'expense') === type) {
    categoryId = kw;
    categoryFrom = 'keyword';
  }
  return { type, amount, merchant, categoryId, categoryFrom, date };
}
