// Malaysian banks, e-wallets and investment platforms: name matching + brand colours.
// Colours are close to each brand's main colour; tweak them here. Logos live in ui/BankLogo.tsx.

export type ProviderKind = 'bank' | 'ewallet' | 'invest';

export interface Provider {
  key: string;
  name: string;
  /** Matched against an account name or OCR text (case-insensitive). */
  aliases: RegExp;
  /** Narrower aliases for screenshot text, where the loose ones also match merchant rows ("GRAB* RIDE"). */
  strictAliases?: RegExp;
  color: string;
  textColor: string;
  /** 2–4 letters for the badge when there is no logo file. */
  short: string;
  kind: ProviderKind;
}

export const PROVIDERS: Provider[] = [
  // E-wallets first, so "Boost" the wallet wins over "Boost Bank" only when "bank" is missing.
  { key: 'tng', name: "Touch 'n Go eWallet", aliases: /\b(?:tng|touch\s*['’n]*\s*go|t\s*n\s*g\s*ewallet)\b/i, color: '#005EB8', textColor: '#FFFFFF', short: 'TNG', kind: 'ewallet' },
  { key: 'grabpay', name: 'GrabPay', aliases: /\bgrab\s*pay\b|\bgrab\b/i, strictAliases: /\bgrab\s*pay\b/i, color: '#00B14F', textColor: '#FFFFFF', short: 'Grab', kind: 'ewallet' },
  { key: 'shopeepay', name: 'ShopeePay', aliases: /\bshopee\s*pay\b|\bshopee\b/i, strictAliases: /\bshopee\s*pay\b/i, color: '#EE4D2D', textColor: '#FFFFFF', short: 'SPay', kind: 'ewallet' },
  { key: 'bigpay', name: 'BigPay', aliases: /\bbig\s*pay\b/i, color: '#1C1C3C', textColor: '#FFFFFF', short: 'Big', kind: 'ewallet' },
  { key: 'boostbank', name: 'Boost Bank', aliases: /\bboost\s*bank\b/i, color: '#E4002B', textColor: '#FFFFFF', short: 'BB', kind: 'bank' },
  { key: 'boost', name: 'Boost', aliases: /\bboost\b/i, color: '#EE2E24', textColor: '#FFFFFF', short: 'Bst', kind: 'ewallet' },
  // Banks
  { key: 'maybank', name: 'Maybank', aliases: /\b(?:maybank(?:2u)?|malayan\s*banking|mae)\b/i, color: '#FFC72C', textColor: '#1A1A1A', short: 'MBB', kind: 'bank' },
  { key: 'cimb', name: 'CIMB', aliases: /\bcimb\b/i, color: '#C8102E', textColor: '#FFFFFF', short: 'CIMB', kind: 'bank' },
  { key: 'publicbank', name: 'Public Bank', aliases: /\b(?:public\s*(?:islamic\s*)?bank|pbb(?:ank)?|pb\s*engage)\b/i, color: '#D71920', textColor: '#FFFFFF', short: 'PBB', kind: 'bank' },
  { key: 'rhb', name: 'RHB', aliases: /\brhb\b/i, color: '#005BAC', textColor: '#FFFFFF', short: 'RHB', kind: 'bank' },
  { key: 'hongleong', name: 'Hong Leong Bank', aliases: /\b(?:hong[\s-]*leong|hlb)\b/i, color: '#002D72', textColor: '#FFFFFF', short: 'HLB', kind: 'bank' },
  { key: 'ambank', name: 'AmBank', aliases: /\bam\s*bank\b|\bamonline\b/i, color: '#E31837', textColor: '#FFFFFF', short: 'Am', kind: 'bank' },
  { key: 'bankislam', name: 'Bank Islam', aliases: /\b(?:bank\s*islam|bimb|be\s*my\s*bank)\b/i, color: '#C4006E', textColor: '#FFFFFF', short: 'BI', kind: 'bank' },
  { key: 'bankrakyat', name: 'Bank Rakyat', aliases: /\bbank\s*rakyat\b|\bibizrakyat\b/i, color: '#004C97', textColor: '#FFFFFF', short: 'BR', kind: 'bank' },
  { key: 'bsn', name: 'BSN', aliases: /\bbsn\b|\bbank\s*simpanan\s*nasional\b/i, color: '#0072BC', textColor: '#FFFFFF', short: 'BSN', kind: 'bank' },
  { key: 'affin', name: 'Affin Bank', aliases: /\baffin\b/i, color: '#00467F', textColor: '#FFFFFF', short: 'AFN', kind: 'bank' },
  { key: 'alliance', name: 'Alliance Bank', aliases: /\balliance\s*bank\b|\ballianceonline\b/i, color: '#00305E', textColor: '#FFFFFF', short: 'ABMB', kind: 'bank' },
  { key: 'ocbc', name: 'OCBC', aliases: /\bocbc\b/i, color: '#E3000F', textColor: '#FFFFFF', short: 'OCBC', kind: 'bank' },
  { key: 'hsbc', name: 'HSBC', aliases: /\bhsbc\b/i, color: '#DB0011', textColor: '#FFFFFF', short: 'HSBC', kind: 'bank' },
  { key: 'uob', name: 'UOB', aliases: /\buob\b/i, color: '#0B3B8C', textColor: '#FFFFFF', short: 'UOB', kind: 'bank' },
  { key: 'scb', name: 'Standard Chartered', aliases: /\bstandard\s*chartered\b|\bstanchart\b|\bscb\b/i, color: '#0473EA', textColor: '#FFFFFF', short: 'SC', kind: 'bank' },
  { key: 'muamalat', name: 'Bank Muamalat', aliases: /\bmuamalat\b/i, color: '#5B2C83', textColor: '#FFFFFF', short: 'BMMB', kind: 'bank' },
  { key: 'agrobank', name: 'Agrobank', aliases: /\bagro\s*bank\b/i, color: '#00843D', textColor: '#FFFFFF', short: 'Agro', kind: 'bank' },
  { key: 'mbsb', name: 'MBSB Bank', aliases: /\bmbsb\b/i, color: '#0095DA', textColor: '#FFFFFF', short: 'MBSB', kind: 'bank' },
  { key: 'gxbank', name: 'GXBank', aliases: /\bgx\s*bank\b|\bgxb\b/i, color: '#5A2D82', textColor: '#FFFFFF', short: 'GX', kind: 'bank' },
  { key: 'ryt', name: 'Ryt Bank', aliases: /\bryt\b/i, color: '#1B1B1B', textColor: '#FFFFFF', short: 'Ryt', kind: 'bank' },
  { key: 'aeonbank', name: 'AEON Bank', aliases: /\baeon\s*bank\b/i, color: '#B60081', textColor: '#FFFFFF', short: 'AEON', kind: 'bank' },
  // Investments / savings schemes
  { key: 'asnb', name: 'ASNB', aliases: /\basnb\b|\basb\b|\bamanah\s*saham\b|\bmyasnb\b/i, color: '#F7A600', textColor: '#1A1A1A', short: 'ASNB', kind: 'invest' },
  { key: 'epf', name: 'EPF / KWSP', aliases: /\bepf\b|\bkwsp\b/i, color: '#003A70', textColor: '#FFFFFF', short: 'EPF', kind: 'invest' },
  { key: 'moomoo', name: 'Moomoo', aliases: /\bmoomoo\b/i, color: '#FF6A00', textColor: '#FFFFFF', short: 'Moo', kind: 'invest' },
  { key: 'rakuten', name: 'Rakuten Trade', aliases: /\brakuten\b/i, color: '#BF0000', textColor: '#FFFFFF', short: 'RT', kind: 'invest' },
  { key: 'stashaway', name: 'StashAway', aliases: /\bstash\s*away\b/i, color: '#0B2A4A', textColor: '#FFFFFF', short: 'SA', kind: 'invest' },
  { key: 'versa', name: 'Versa', aliases: /\bversa\b/i, color: '#2E2A7A', textColor: '#FFFFFF', short: 'VRS', kind: 'invest' },
];

const BY_KEY = new Map(PROVIDERS.map((p) => [p.key, p]));

export function providerByKey(key: string | null | undefined): Provider | null {
  return key ? BY_KEY.get(key) ?? null : null;
}

/**
 * Finds a provider in an account name or screenshot text. The earliest match in the text wins.
 * `strict` (screenshot text): wallets only match their full name ("GrabPay"), not a bare "Grab" merchant row.
 */
export function detectProvider(text: string | null | undefined, opts: { strict?: boolean } = {}): Provider | null {
  if (!text) return null;
  let best: { p: Provider; at: number } | null = null;
  for (const p of PROVIDERS) {
    const m = ((opts.strict && p.strictAliases) || p.aliases).exec(text);
    if (m && (!best || m.index < best.at)) best = { p, at: m.index };
  }
  return best?.p ?? null;
}

/** Provider for an account: the saved key first, then the name. */
export function providerFor(a: { name: string; provider?: string | null } | null | undefined): Provider | null {
  if (!a) return null;
  return providerByKey(a.provider) ?? detectProvider(a.name);
}

/** Black or white text for a background colour. */
export function readableOn(hex: string): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return '#FFFFFF';
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.6 ? '#1A1A1A' : '#FFFFFF';
}

export const AUTO_COLOR = 'auto';

/** Card colour: the user's pick, else the brand colour, else a default for the account type. */
export function cardColor(a: { name: string; type: string; color?: string | null; provider?: string | null }): string {
  if (a.color && a.color !== AUTO_COLOR) return a.color;
  const p = providerFor(a);
  if (p) return p.color;
  return TYPE_COLOR[a.type] ?? '#1F5C4A';
}

const TYPE_COLOR: Record<string, string> = {
  cash: '#1F5C4A',
  bank: '#22304A',
  ewallet: '#155E75',
  credit: '#2E2E35',
  loan: '#7A1F2B',
  investment: '#3D2E6B',
  asset: '#5C3D1F',
};
