import type { useRouter } from 'expo-router';

/** Go back, or to Home when the screen was opened directly (deep link, web reload). */
export function goBack(router: ReturnType<typeof useRouter>) {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
