// Share-to-app links ("moneyrecord://dataUrl=…") are handled by ShareInbox, not by a route.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.includes('dataUrl=') ? '/' : path;
}
