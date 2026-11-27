// Groq chat-completions request helpers (OpenAI-compatible API, same shape as DeepSeek). Pure code, unit-tested.
import { deepseekBody } from './deepseek';

export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
/** Groq's vision model (free key from console.groq.com). */
export const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b';

/** Body for one scan: prompt + phone OCR text + image, with JSON-only replies. */
export function groqBody(model: string, prompt: string, ocrText: string | null, image: { base64: string; mime: string } | null) {
  return { ...deepseekBody(model, prompt, ocrText, image), response_format: { type: 'json_object' as const } };
}
