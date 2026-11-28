import { describe, expect, it } from 'vitest';
import { emvFields, parsePaymentQrs, qrCropBox, qrPayeeName, suggestQrName } from './paymentQr';
import { findQr, pngPixels } from './qrFind';
import { DUITNOW_SCREENSHOT_PNG } from './__fixtures__/duitnowScreenshot';

// Fake DuitNow QR (made-up payee), drawn 297px wide at (212, 420) inside a red frame on a 720×1280 "screenshot".
const PAYLOAD = '00020101021126280014A000000615000101068900535204581253034585802MY5913AHMAD BIN ALI6012KUALA LUMPUR63045540';
const QR = { x: 212, y: 420, side: 297 };
const FRAME_INNER = 194; // the red frame ends here on the left/top; the crop must not reach it

function bytes(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
const fixtureBuffer = () => bytes(DUITNOW_SCREENSHOT_PNG);

describe('payment QR list', () => {
  it('keeps good entries and drops broken ones', () => {
    const raw = JSON.stringify([
      { id: 'a', name: ' DuitNow ', image: 'data:image/png;base64,AAA', payload: 'x' },
      { id: 'b', name: '', image: 'data:image/jpeg;base64,BBB' },
      { id: 'c', name: 'Web link', image: 'https://example.com/qr.png' },
      { name: 'No id', image: 'data:image/png;base64,CCC' },
      null,
    ]);
    expect(parsePaymentQrs(raw)).toEqual([
      { id: 'a', name: 'DuitNow', image: 'data:image/png;base64,AAA', payload: 'x' },
      { id: 'b', name: 'Payment QR', image: 'data:image/jpeg;base64,BBB', payload: null },
    ]);
  });

  it('is empty for nothing or junk', () => {
    expect(parsePaymentQrs(null)).toEqual([]);
    expect(parsePaymentQrs('not json')).toEqual([]);
    expect(parsePaymentQrs('{"id":"a"}')).toEqual([]);
  });
});

describe('reading the QR text', () => {
  it('splits EMV fields', () => {
    const f = emvFields(PAYLOAD);
    expect(f['59']).toBe('AHMAD BIN ALI');
    expect(f['53']).toBe('458');
    expect(f['26']).toContain('A000000615');
    expect(emvFields('https://example.com')).toEqual({});
  });

  it('names a DuitNow QR and numbers repeats', () => {
    expect(suggestQrName(PAYLOAD)).toBe('DuitNow QR');
    expect(suggestQrName(PAYLOAD, ['duitnow qr'])).toBe('DuitNow QR 2');
    expect(suggestQrName(PAYLOAD, ['DuitNow QR', 'DuitNow QR 2'])).toBe('DuitNow QR 3');
    expect(suggestQrName('https://pay.example.com/abc')).toBe('Payment QR');
    expect(suggestQrName(null)).toBe('Payment QR');
  });

  it('tidies the payee name', () => {
    expect(qrPayeeName(PAYLOAD)).toBe('Ahmad Bin Ali');
    expect(qrPayeeName('hello')).toBeNull();
    expect(qrPayeeName(null)).toBeNull();
  });
});

describe('crop box', () => {
  const corners = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 },
  ];

  it('is square, centred and maps a half-size search back to full size', () => {
    // Version 1 = 21 modules, so 0.4 of a module each side of a 200px code is about 3.8px.
    const box = qrCropBox(corners, 1, 0.5, 1000, 1000);
    expect(box.width).toBe(box.height);
    expect(box.originX).toBeGreaterThan(190);
    expect(box.originX).toBeLessThanOrEqual(197);
    expect(box.originX + box.width).toBeGreaterThanOrEqual(400);
    expect(box.originX + box.width).toBeLessThan(410);
  });

  it('stays inside the picture', () => {
    const box = qrCropBox(corners.map((p) => ({ x: p.x - 99, y: p.y - 99 })), 1, 1, 150, 150);
    expect(box.originX).toBe(0);
    expect(box.originY).toBe(0);
    expect(box.originX + box.width).toBeLessThanOrEqual(150);
    expect(box.originY + box.height).toBeLessThanOrEqual(150);
  });
});

describe('finding a QR in a screenshot', () => {
  it('reads it and cuts tight inside the frame', () => {
    const px = pngPixels(fixtureBuffer());
    expect(px.width).toBe(720);
    const found = findQr(px.rgba, px.width, px.height);
    expect(found?.data).toBe(PAYLOAD);
    const box = qrCropBox(found!.corners, found!.version, 1, px.width, px.height);
    expect(box.originX).toBeGreaterThan(FRAME_INNER);
    expect(box.originX).toBeLessThanOrEqual(QR.x);
    expect(box.originY).toBeLessThanOrEqual(QR.y);
    expect(box.originX + box.width).toBeGreaterThanOrEqual(QR.x + QR.side);
    expect(box.originY + box.height).toBeGreaterThanOrEqual(QR.y + QR.side);
    expect(box.width).toBeLessThan(QR.side + 30);
  });

  it('works on a shrunk copy (the phone searches smaller first)', () => {
    const big = pngPixels(fixtureBuffer());
    const w = big.width / 2, h = big.height / 2;
    const small = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) small.set(big.rgba.subarray(((y * 2) * big.width + x * 2) * 4, ((y * 2) * big.width + x * 2) * 4 + 4), (y * w + x) * 4);
    const found = findQr(small, w, h);
    expect(found?.data).toBe(PAYLOAD);
    const box = qrCropBox(found!.corners, found!.version, 0.5, big.width, big.height);
    expect(box.originX).toBeGreaterThan(FRAME_INNER);
    expect(box.originX + box.width).toBeGreaterThanOrEqual(QR.x + QR.side);
  });

  it('finds nothing in a blank picture', () => {
    const blank = new Uint8ClampedArray(200 * 200 * 4).fill(255);
    expect(findQr(blank, 200, 200)).toBeNull();
  });

  it('puts see-through pixels on white', () => {
    // 2×1 PNG: black fully see-through, then black half see-through.
    const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAC0lEQVR4AWOAggYAAIkAgUxUVQ4AAAAASUVORK5CYII=';
    const px = pngPixels(bytes(b64));
    expect(Array.from(px.rgba)).toEqual([255, 255, 255, 255, 127, 127, 127, 255]);
  });
});
