// Hands an image to the "Check bill" screen (router params can't carry files).
export interface CheckImage {
  uri: string;
  width?: number;
  height?: number;
}
export type CheckOrigin = 'share' | 'camera' | 'gallery';

let pending: { image: CheckImage; origin: CheckOrigin } | null = null;

export function openCheck(image: CheckImage, origin: CheckOrigin) {
  pending = { image, origin };
}
export function takeCheck() {
  const p = pending;
  pending = null;
  return p;
}
