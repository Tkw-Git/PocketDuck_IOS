// Finds a QR code in a PNG, offline and in plain JS (UPNG decodes the pixels, jsQR finds the code).
// Used when you add a payment QR: it checks the picture really has a readable QR and where it is, so it can be cut out.
import jsQR from 'jsqr';
import UPNG from 'upng-js';
import type { Point } from './paymentQr';

export interface QrFound {
  /** The code's four outer corners, in the searched picture's pixels. */
  corners: Point[];
  version: number;
  /** What the QR says. */
  data: string;
}

/** PNG bytes → RGBA pixels on white (a see-through PNG would otherwise read as black and hide the code). */
export function pngPixels(buffer: ArrayBuffer): { rgba: Uint8ClampedArray; width: number; height: number } {
  const img = UPNG.decode(buffer);
  const rgba = new Uint8ClampedArray(UPNG.toRGBA8(img)[0]);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 255) continue;
    const k = a / 255;
    rgba[i] = rgba[i] * k + 255 * (1 - k);
    rgba[i + 1] = rgba[i + 1] * k + 255 * (1 - k);
    rgba[i + 2] = rgba[i + 2] * k + 255 * (1 - k);
    rgba[i + 3] = 255;
  }
  return { rgba, width: img.width, height: img.height };
}

export function findQr(rgba: Uint8ClampedArray, width: number, height: number): QrFound | null {
  const hit = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
  if (!hit || !hit.data) return null;
  const L = hit.location;
  return { corners: [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner], version: hit.version, data: hit.data };
}
