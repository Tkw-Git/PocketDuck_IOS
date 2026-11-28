// The part of upng-js (pure-JS PNG decoder) the payment QR finder uses. The package ships no types.
declare module 'upng-js' {
  interface UpngImage {
    width: number;
    height: number;
    depth: number;
    ctype: number;
    data: ArrayBuffer;
    tabs: Record<string, unknown>;
    frames: unknown[];
  }
  const UPNG: {
    decode(buffer: ArrayBuffer): UpngImage;
    /** One RGBA ArrayBuffer per frame (a still PNG has one). */
    toRGBA8(img: UpngImage): ArrayBuffer[];
  };
  export default UPNG;
}
