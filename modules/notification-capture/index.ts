// JS side of the local Android module (modules/notification-capture). Missing in Expo Go and the browser.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface CapturedNotification {
  /** Queue id, for ackQueue. */
  id?: string;
  package: string;
  /** App name taken from the notification itself. */
  label?: string;
  title: string;
  text: string;
  postedAt: number;
  /** The setup checklist's own test notification. */
  test?: boolean;
}

export interface AccessState {
  granted: boolean;
  sdk: number;
  manufacturer: string;
  /** Android 13+ and installed from an APK: "Notification access" is greyed out until restricted settings are allowed. */
  restrictedLikely: boolean;
  batteryUnrestricted: boolean;
  canPostNotifications: boolean;
  connectedAt: number;
  lastCaughtAt: number;
  /** 0 while the listener is connected; otherwise when Android last unbound it (older builds: missing). */
  disconnectedAt?: number;
  /** Live: Android is delivering notifications to PocketDuck right now (older builds: missing). */
  connected?: boolean;
  /** When the listener last received any notification from any app (saved at most once a minute). */
  lastHeardAt?: number;
}

interface NativeCapture {
  getAccessState(): AccessState;
  hasAccess(): boolean;
  openAccessSettings(): void;
  openAppInfo(): void;
  openBatterySettings(): void;
  requestRebind(): boolean | void;
  addListener?(event: 'onCaptured', listener: () => void): { remove(): void };
  postTestAlert(): boolean;
  setAllowedPackages(packages: string[]): void;
  reset?(): void;
  drain(): string;
  peek?(): string;
  ack?(ids: string[]): void;
  seenPackages(): string;
  appLabel(pkg: string): string | null;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeCapture>('NotificationCapture') : null;

export const captureAvailable = () => native !== null;
export const hasAccess = () => native?.hasAccess() ?? false;
export const accessState = (): AccessState | null => native?.getAccessState() ?? null;
export const openAccessSettings = () => native?.openAccessSettings();
export const openAppInfo = () => native?.openAppInfo();
export const openBatterySettings = () => native?.openBatterySettings();
/** Connects the listener again if Android dropped it (does nothing when it is connected or access is off). */
export const requestRebind = () => native?.requestRebind();

/** Calls back when the listener queued a notification while the app is running. Returns an unsubscribe function. */
export function onCaptured(listener: () => void): () => void {
  if (!native?.addListener) return () => undefined;
  try {
    const sub = native.addListener('onCaptured', listener);
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}
export const postTestAlert = () => native?.postTestAlert() ?? false;
export const setAllowedPackages = (p: string[]) => native?.setAllowedPackages(p);
export function resetCapture() {
  if (native?.reset) native.reset();
  else {
    setAllowedPackages([]);
    drain();
  }
}
export const appLabel = (pkg: string) => native?.appLabel(pkg) ?? null;

export function drain(): CapturedNotification[] {
  if (!native) return [];
  try {
    return JSON.parse(native.drain()) as CapturedNotification[];
  } catch {
    return [];
  }
}

/**
 * Everything queued, oldest first, still in the queue. Call ackQueue with each id once it is saved, so nothing is
 * lost if saving fails or the app closes part-way. (A build without peek falls back to drain: read once.)
 */
export function peekQueue(): CapturedNotification[] {
  if (!native) return [];
  if (!native.peek) return drain();
  try {
    return JSON.parse(native.peek()) as CapturedNotification[];
  } catch {
    return [];
  }
}

/** Removes saved notifications from the queue. */
export function ackQueue(ids: string[]) {
  if (ids.length) native?.ack?.(ids);
}

/** Apps seen posting RM amounts: package -> {label, at}. Older builds stored just a time. */
export function seenPackages(): Record<string, { label: string | null; at: number }> {
  if (!native) return {};
  try {
    const raw = JSON.parse(native.seenPackages()) as Record<string, number | { label?: string; at?: number }>;
    const out: Record<string, { label: string | null; at: number }> = {};
    for (const [k, v] of Object.entries(raw)) out[k] = typeof v === 'number' ? { label: null, at: v } : { label: v.label ?? null, at: v.at ?? 0 };
    return out;
  } catch {
    return {};
  }
}

// ---------- PDF receipts (shared from bank apps) ----------
interface NativePdf {
  render(uri: string, maxPages: number): Promise<string[]>;
}
const pdf = Platform.OS === 'android' ? requireOptionalNativeModule<NativePdf>('PdfPages') : null;

/** First pages of a PDF as JPEG file URIs (null when this build can't render PDFs). */
export async function pdfToImages(uri: string, maxPages = 3): Promise<string[] | null> {
  if (!pdf) return null;
  return pdf.render(uri, maxPages);
}
