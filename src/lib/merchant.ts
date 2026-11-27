// Normalised merchant key used for merchant -> category memory and duplicate checks.
// "GRAB*FOOD 8812 KL", "Grab Food" -> "grab food"

const NOISE = new Set([
  'sdn', 'bhd', 'berhad', 'enterprise', 'ent', 'trading', 'plt', 'm', 'malaysia', 'my', 'store', 'outlet',
  'kl', 'pj', 'kuala', 'lumpur', 'selangor', 'payment', 'pymt', 'pmt', 'purchase', 'pos', 'duitnow', 'qr',
]);

export function merchantKey(raw: string | null | undefined): string {
  if (!raw) return '';
  const words = raw
    .toLowerCase()
    .replace(/[*#@_/\\|.,()\[\]{}'"`~!?:;+=&-]+/g, ' ')
    .replace(/\d+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !NOISE.has(w));
  return words.slice(0, 3).join(' ');
}

/**
 * Drops company suffixes and registration numbers from a shop name:
 * "99 SPEED MART S/B (519537-X)" -> "99 SPEED MART", "MR. D.I.Y. (M) SDN BHD" -> "MR. DIY".
 */
export function cleanShopName(raw: string): string {
  return raw
    .replace(/\(\s*\d[\d\s-]*-?[A-Z]?\s*\)/g, ' ') // (519537-X)
    .replace(/\(\s*(m|malaysia)\s*\)/gi, ' ')
    .replace(/(^|\s)(sdn\.?\s*bhd\.?|s\/b|bhd\.?|berhad|plt|llp)(?=\s|,|$)/gi, ' ')
    .replace(/\b((?:[A-Za-z]\.){2,})/g, (m) => m.replace(/\./g, '')) // D.I.Y. -> DIY
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,.-]+$/, '')
    .trim();
}

/** Title-case a merchant name for display when OCR gives ALL CAPS. */
export function prettyMerchant(raw: string): string {
  const s = raw.trim();
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
