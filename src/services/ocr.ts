// On-device ML Kit: text recognition and the document scanner. Free and offline.
// Both are native modules that exist only in the PocketDuck app build (development / release build).
// In Expo Go and the browser they are missing, and the app falls back to AI-only scanning.
import { Platform } from 'react-native';
import { sortOcrLines, type OcrLine } from '../lib/billFinder';
import { expectExternal } from './appLock';

type TextModule = { recognizeText(path: string): Promise<{ text: string; blocks: { lines: { text: string; frame: OcrLine['frame'] }[] }[] }> };
type ScannerModule = {
  launchDocumentScannerAsync(o: { pageLimit?: number; galleryImportAllowed?: boolean; scannerMode?: string; resultFormats?: string }): Promise<{ canceled: boolean; pages?: string[] | null }>;
};

let textMod: TextModule | null | undefined;
let scanMod: ScannerModule | null | undefined;

function load<T>(get: () => T): T | null {
  if (Platform.OS === 'web') return null;
  try {
    return get();
  } catch {
    return null; // native module not in this build (Expo Go)
  }
}

function text(): TextModule | null {
  if (textMod === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    textMod = load(() => require('@infinitered/react-native-mlkit-text-recognition') as TextModule);
  }
  return textMod;
}
function scanner(): ScannerModule | null {
  if (scanMod === undefined && Platform.OS === 'android') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    scanMod = load(() => require('@infinitered/react-native-mlkit-document-scanner') as ScannerModule);
  }
  return scanMod ?? null;
}

export const ocrAvailable = () => text() !== null;
export const scannerAvailable = () => scanner() !== null;

export interface OcrResult {
  lines: OcrLine[];
  text: string;
}

/** Reads all text in the image on the phone. null when on-device OCR isn't in this build. */
export async function readText(uri: string): Promise<OcrResult | null> {
  const m = text();
  if (!m) return null;
  const r = await m.recognizeText(uri);
  const lines = sortOcrLines(r.blocks.flatMap((b) => b.lines.map((l) => ({ text: l.text, frame: l.frame }))));
  return { lines, text: lines.map((l) => l.text).join('\n') };
}

/** ML Kit document scanner: finds the edges, crops and flattens. Returns the page image URI, or null if cancelled. */
export async function scanDocument(): Promise<string | null> {
  const m = scanner();
  if (!m) throw new Error('The document scanner needs the PocketDuck app build.');
  expectExternal();
  const r = await m.launchDocumentScannerAsync({ pageLimit: 1, galleryImportAllowed: true, scannerMode: 'full', resultFormats: 'jpeg' });
  if (r.canceled || !r.pages?.length) return null;
  return r.pages[0];
}
