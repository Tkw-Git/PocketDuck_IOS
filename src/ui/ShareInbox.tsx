// Receives images shared to PocketDuck from other apps (Android share menu).
// One image -> "Check bill". Several -> the Scan inbox, one progress row per image.
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ShareIntentModule, useShareIntentContext } from 'expo-share-intent';
import { openCheck } from '../services/checkSession';
import { enqueue, resumeJobs } from '../services/scanQueue';
import { addSharedText } from '../services/notifications';
import { pdfToImages } from '../../modules/notification-capture';
import { formatMoney } from '../lib/money';
import { toast } from './toast';

const MAX_SHARE = 10;

// expo-share-intent turns each Android file into its MediaStore path (/storage/emulated/0/...) and drops the
// content:// link. The app has no storage permission, so that path can't be opened; the content:// link can
// (Android grants read access to it with the share). Keep the raw links from the native event, by file path.
const contentUris = new Map<string, string>();

/**
 * Put directly inside <ShareIntentProvider> (before the database provider, which renders its children late).
 * Registered in an effect, not when the file loads: at load time the native module may not be ready (that
 * crashed the development build's launcher). A child's effect runs before ShareIntentProvider's own effect,
 * which is the one that asks Android for the shared files, so no event is missed.
 */
export function ShareUriCatcher() {
  useEffect(() => {
    try {
      const sub = ShareIntentModule?.addListener('onChange', (event) => {
        // Android sends an object (iOS a JSON string, but share is Android-only here).
        const raw = event?.value as unknown as { files?: { contentUri?: string; filePath?: string }[] } | string | undefined;
        if (!raw || typeof raw === 'string') return;
        for (const f of raw.files ?? []) if (f.contentUri && f.filePath) contentUris.set(`file://${f.filePath}`, f.contentUri);
      });
      return () => sub?.remove();
    } catch {
      return undefined;
    }
  }, []);
  return null;
}

export function ShareInbox() {
  const db = useSQLiteContext();
  const router = useRouter();
  const nav = useRootNavigationState();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const busy = useRef(false);

  useEffect(() => {
    if (!hasShareIntent || !nav?.key || busy.current) return;
    const all = shareIntent.files ?? [];
    const text = (shareIntent.text ?? shareIntent.webUrl ?? '').trim();
    resetShareIntent();
    const uriOf = (f: (typeof all)[number]) => {
      const path = f.path.startsWith('file:') || f.path.startsWith('content:') ? f.path : `file://${f.path}`;
      return contentUris.get(path) ?? path;
    };
    busy.current = true;
    (async () => {
      try {
        // Photos and screenshots as they are; PDF receipts (bank apps) become a picture of page 1.
        const images: { uri: string; width?: number; height?: number }[] = [];
        let unreadable = 0;
        for (const f of all) {
          const isPdf = f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.fileName ?? f.path);
          if (f.mimeType?.startsWith('image/')) images.push({ uri: uriOf(f), width: f.width ?? undefined, height: f.height ?? undefined });
          else if (isPdf) {
            const pages = await pdfToImages(uriOf(f), 1).catch(() => null);
            if (pages?.length) images.push({ uri: pages[0] });
            else unreadable++;
          } else unreadable++;
        }
        // Shared text, e.g. "You have paid RM12.50 to ZUS Coffee" from an e-wallet's Share button.
        if (!images.length && text) {
          const r = await addSharedText(db, text);
          if (r) {
            toast(`Found ${formatMoney(r.amount)}${r.merchant ? ` · ${r.merchant}` : ''} — check it in the Review queue`, 'ok', { label: 'Review', onPress: () => router.push('/review') });
            router.push('/review');
          } else Alert.alert('No amount found', 'PocketDuck reads photos, screenshots, PDF receipts and payment text with an RM amount.');
          return;
        }
        if (!images.length) {
          return Alert.alert(
            'PocketDuck can’t read this',
            unreadable ? 'Share a photo, screenshot, PDF receipt or payment text.' : 'Share a photo or screenshot of a bill to add it.',
          );
        }
        if (images.length === 1) {
          openCheck(images[0], 'share');
          router.push('/check');
          return;
        }
        // Several: each gets a row with its own progress in the Scan inbox (read one at a time).
        if (images.length > MAX_SHARE) Alert.alert('PocketDuck', `Only the first ${MAX_SHARE} are read. Share the rest after these.`);
        const batch = await enqueue(db, images.slice(0, MAX_SHARE), 'share');
        router.push({ pathname: '/inbox', params: { batch } });
      } catch (e) {
        Alert.alert("Couldn't start scanning", (e as Error).message);
      } finally {
        busy.current = false;
      }
    })();
  }, [hasShareIntent, nav?.key, shareIntent, resetShareIntent, router, db]);

  // Images left half-read when the app was closed carry on.
  useEffect(() => {
    resumeJobs(db).catch(() => undefined);
  }, [db]);

  return null;
}
