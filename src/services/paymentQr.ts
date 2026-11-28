// Payment QRs you save to put on shared bills (DuitNow, TNG, bank). Kept in the settings table on this phone:
// a backup file carries them, "Delete all data" removes them, and they are never sent anywhere.
import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import * as repo from '../db/repo';
import { PAYMENT_QRS_KEY, parsePaymentQrs, qrCropBox, type PaymentQr } from '../lib/paymentQr';
import { findQr, pngPixels, type QrFound } from '../lib/qrFind';

export async function listPaymentQrs(db: SQLiteDatabase): Promise<PaymentQr[]> {
  return parsePaymentQrs(await repo.getSetting(db, PAYMENT_QRS_KEY));
}

async function write(db: SQLiteDatabase, list: PaymentQr[]) {
  await repo.setSetting(db, PAYMENT_QRS_KEY, list.length ? JSON.stringify(list) : null);
}

/** Adds a new QR at the end, or updates the one with the same id. */
export async function savePaymentQr(db: SQLiteDatabase, qr: Omit<PaymentQr, 'id'> & { id?: string }): Promise<PaymentQr> {
  const name = qr.name.trim();
  if (!name) throw new Error('Give the QR a name.');
  const list = await listPaymentQrs(db);
  const saved: PaymentQr = { id: qr.id ?? repo.uid(), name, image: qr.image, payload: qr.payload };
  const at = list.findIndex((q) => q.id === saved.id);
  if (at >= 0) list[at] = saved;
  else list.push(saved);
  await write(db, list);
  return saved;
}

export async function deletePaymentQr(db: SQLiteDatabase, id: string) {
  await write(db, (await listPaymentQrs(db)).filter((q) => q.id !== id));
}

/** The default is the first in the list. */
export async function makeDefaultPaymentQr(db: SQLiteDatabase, id: string) {
  const list = await listPaymentQrs(db);
  const q = list.find((x) => x.id === id);
  if (!q) return;
  await write(db, [q, ...list.filter((x) => x.id !== id)]);
}

// ---------- reading a picked picture ----------

/** Longest side of the saved QR picture. Big enough to stay sharp on the shared bill, small enough for the settings table. */
const OUT = 560;
/** Search sizes (longest side). A small code in a big screenshot reads best large; a big one is steadier smaller. */
const SEARCH = [900, 1400, 600];

async function readBytes(uri: string): Promise<ArrayBuffer> {
  return Platform.OS === 'web' ? (await fetch(uri)).arrayBuffer() : new File(uri).arrayBuffer();
}

/** The size the manipulator sees (photo rotation applied), so crop boxes line up. */
async function sizeOf(uri: string) {
  const ref = await ImageManipulator.manipulate(uri).renderAsync();
  return { width: ref.width, height: ref.height };
}

async function search(uri: string, width: number, height: number): Promise<{ found: QrFound; scale: number } | null> {
  const long = Math.max(width, height);
  const tried = new Set<number>();
  for (const side of SEARCH) {
    const s = Math.min(1, side / long);
    const key = Math.round(s * 1000);
    if (tried.has(key)) continue;
    tried.add(key);
    const ctx = ImageManipulator.manipulate(uri);
    if (s < 1) ctx.resize(width >= height ? { width: Math.round(width * s) } : { height: Math.round(height * s) });
    const ref = await ctx.renderAsync();
    const png = await ref.saveAsync({ format: SaveFormat.PNG });
    const px = pngPixels(await readBytes(png.uri));
    const found = findQr(px.rgba, px.width, px.height);
    if (found) return { found, scale: px.width / width };
  }
  return null;
}

async function toDataUri(ctx: ReturnType<typeof ImageManipulator.manipulate>, format: SaveFormat, mime: string) {
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format, compress: 0.9, base64: true });
  if (!out.base64) throw new Error("Couldn't read the picture.");
  return `data:${mime};base64,${out.base64}`;
}

export interface QrFromPicture {
  image: string;
  payload: string;
}

/**
 * Finds the QR in a picked picture and cuts it out as a PNG. null when no readable QR is in it.
 * All on the phone: the picture is only resized and read here.
 */
export async function qrFromPicture(uri: string): Promise<QrFromPicture | null> {
  const { width, height } = await sizeOf(uri);
  const hit = await search(uri, width, height);
  if (!hit) return null;
  const box = qrCropBox(hit.found.corners, hit.found.version, hit.scale, width, height);
  const ctx = ImageManipulator.manipulate(uri).crop(box);
  if (Math.max(box.width, box.height) > OUT) ctx.resize(box.width >= box.height ? { width: OUT } : { height: OUT });
  return { image: await toDataUri(ctx, SaveFormat.PNG, 'image/png'), payload: hit.found.data };
}

/** Fallback when no QR could be found: keep the whole picture, shrunk. Friends may still be able to scan it. */
export async function wholePicture(uri: string): Promise<string> {
  const { width, height } = await sizeOf(uri);
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > 900) ctx.resize(width >= height ? { width: 900 } : { height: 900 });
  return toDataUri(ctx, SaveFormat.JPEG, 'image/jpeg');
}
