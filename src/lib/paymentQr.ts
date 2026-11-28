// Payment QR: a picture of your own DuitNow / TNG / bank receive QR that goes on shared bills so friends can scan and pay.
// Done the way Pip does it: the QR is found in your screenshot, cut tight to the code and kept as a small PNG.
// It is never re-drawn from its text, so what friends scan is exactly what your bank gave you.
// Pure helpers only (no React Native) so they can be tested.

export interface PaymentQr {
  id: string;
  /** What you call it, e.g. "DuitNow · Maybank". Shown under the QR on the bill. */
  name: string;
  /** data:image/png;base64,… (or image/jpeg when the whole picture was kept). */
  image: string;
  /** What the QR says, when it could be read. Used to spot the same QR saved twice. */
  payload: string | null;
}

/** settings key: JSON list of PaymentQr. The first one is the default on shared bills. */
export const PAYMENT_QRS_KEY = 'payment_qrs';

export function parsePaymentQrs(raw: string | null | undefined): PaymentQr[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: PaymentQr[] = [];
  for (const q of data) {
    if (!q || typeof q !== 'object') continue;
    const { id, name, image, payload } = q as Record<string, unknown>;
    if (typeof id !== 'string' || !id || typeof image !== 'string' || !image.startsWith('data:image/')) continue;
    out.push({
      id,
      name: typeof name === 'string' && name.trim() ? name.trim() : 'Payment QR',
      image,
      payload: typeof payload === 'string' && payload ? payload : null,
    });
  }
  return out;
}

export interface Point {
  x: number;
  y: number;
}

export interface CropBox {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/**
 * Square crop around a QR found in a picture, in the original picture's pixels.
 * `corners` are the code's four outer corners in the picture that was searched, which was `scale` times the original
 * (0.5 = searched at half size). Like Pip, it cuts tight to the code plus a sliver of margin: whatever is around the
 * code on screen (a title, a coloured frame) stays out, and the bill adds its own white border.
 */
export function qrCropBox(corners: Point[], version: number | null | undefined, scale: number, width: number, height: number): CropBox {
  const xs = corners.map((p) => p.x / scale);
  const ys = corners.map((p) => p.y / scale);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = Math.max(x1 - x0, y1 - y0);
  const modules = version && version > 0 ? 17 + 4 * version : 29;
  // 0.4 of a module each side: enough to cover a slightly-off corner guess, too little to pick up a frame.
  const half = (side + (side / modules) * 0.8) / 2;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const left = Math.max(0, Math.floor(cx - half));
  const top = Math.max(0, Math.floor(cy - half));
  const right = Math.min(width, Math.ceil(cx + half));
  const bottom = Math.min(height, Math.ceil(cy + half));
  return { originX: left, originY: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

/** Top-level EMVCo TLV fields ("000201…"), the format DuitNow and most bank QRs use. Empty when it isn't one. */
export function emvFields(payload: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!/^000201/.test(payload)) return out;
  let i = 0;
  while (i + 4 <= payload.length) {
    const tag = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (!/^\d\d$/.test(tag) || !Number.isInteger(len) || i + 4 + len > payload.length) break;
    out[tag] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

/** A starting name for a new QR: "DuitNow QR" when it is one (PayNet's id A000000615), else "Payment QR". */
export function suggestQrName(payload: string | null, existing: string[] = []): string {
  let base = 'Payment QR';
  if (payload) {
    const f = emvFields(payload);
    const accounts = Object.entries(f).filter(([tag]) => Number(tag) >= 26 && Number(tag) <= 51).map(([, v]) => v);
    if (accounts.some((v) => /A000000615/i.test(v)) || /duitnow/i.test(payload)) base = 'DuitNow QR';
  }
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** The payee name inside the QR (EMV field 59), tidied: "AHMAD BIN ALI" → "Ahmad Bin Ali". */
export function qrPayeeName(payload: string | null): string | null {
  if (!payload) return null;
  const name = emvFields(payload)['59']?.trim();
  if (!name) return null;
  return name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
