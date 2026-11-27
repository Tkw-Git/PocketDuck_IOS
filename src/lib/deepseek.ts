// DeepSeek chat-completions request/response helpers (OpenAI-compatible API). Pure code, unit-tested.

export const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash';

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

/**
 * Body for one scan. The OCR text read on the phone goes with the image (better on small print).
 * The app always sends the image; `image` null is kept for callers that have no image.
 */
export function deepseekBody(model: string, prompt: string, ocrText: string | null, image: { base64: string; mime: string } | null) {
  const text = ocrText?.trim()
    ? `${prompt}\n\nText read from the image on the phone (may contain mistakes${image ? '; the image is the source of truth' : ''}):\n"""\n${ocrText.trim().slice(0, 12000)}\n"""`
    : prompt;
  const content: Part[] = [{ type: 'text', text }];
  if (image) content.push({ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } });
  return { model, temperature: 0, messages: [{ role: 'user', content }] };
}

/** Text of the first choice; content can be a string or a list of parts. */
export function deepseekReplyText(j: any): string {
  const c = j?.choices?.[0]?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
  return '';
}
