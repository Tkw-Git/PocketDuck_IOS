// Turns AI service failures into plain messages that tell the user what to do next.

export interface AiFailure {
  provider: 'gemini' | 'groq' | 'deepseek';
  status?: number; // HTTP status; undefined for network failures
  message?: string; // raw message, kept only as a fallback
}

export function friendlyAiError(f: AiFailure): string {
  if (f.status === undefined) {
    const name = f.provider === 'deepseek' ? 'DeepSeek' : f.provider === 'groq' ? 'Groq' : 'Google Gemini';
    return `Couldn't reach ${name}. Check your internet connection and try again.`;
  }
  if (f.provider === 'deepseek') {
    const m = (f.message ?? '').toLowerCase();
    if (f.status === 401) return 'DeepSeek rejected your key. Check it in Settings → AI (create a new one at platform.deepseek.com).';
    if (f.status === 402) return 'Your DeepSeek balance is empty. Top up at platform.deepseek.com, or turn AI off and use free on-phone reading.';
    if (f.status === 429) return 'DeepSeek is limiting requests right now. Wait a minute and try again.';
    if (f.status === 400 && m.includes('image')) return "This DeepSeek model can't read images. Clear the model field in Settings → AI to use the default (deepseek-flash).";
    if (f.status === 400 && m.includes('model')) return 'That DeepSeek model name was not found. Clear the model field in Settings → AI to use the default.';
    if (f.status === 422 || f.status === 400) return `DeepSeek couldn't read this request${f.message ? ` (${f.message})` : ''}. Try a smaller or clearer image.`;
    if (f.status >= 500) return 'DeepSeek is busy or having trouble right now. Try again in a moment.';
    return `DeepSeek couldn't read this image${f.message ? ` (${f.message})` : ''}.`;
  }
  if (f.provider === 'groq') {
    const m = (f.message ?? '').toLowerCase();
    if (f.status === 401 || f.status === 403) return 'Groq rejected your key. Check it in Settings → AI (create a new one at console.groq.com/keys).';
    if (f.status === 429) return "Your Groq key has hit Groq's free limit for now. Wait a minute and try again.";
    if (f.status === 413) return 'This image is too large for Groq. Crop it or try a smaller photo.';
    if (f.status === 404 || (m.includes('model') && m.includes('not exist')))
      return 'That Groq model name was not found. Clear the model field in Settings → AI to use the default.';
    if (f.status === 400 && m.includes('json')) return "Groq's reply wasn't clean data this time. Try again.";
    if (f.status === 400 && m.includes('image')) return "This Groq model can't read images. Clear the model field in Settings → AI to use the default.";
    if (f.status >= 500) return 'Groq is busy or having trouble right now. Try again in a moment.';
    return `Groq couldn't read this image${f.message ? ` (${f.message})` : ''}. Try a clearer photo.`;
  }
  // Direct Gemini (own key)
  const m = (f.message ?? '').toLowerCase();
  if (f.status === 400 && (m.includes('api key') || m.includes('api_key'))) return 'Google rejected your Gemini key. Check it in Settings → AI (copy it again from aistudio.google.com).';
  if (f.status === 401 || f.status === 403) return "Your Gemini key isn't allowed to use this model. Check the key in Settings → AI.";
  if (f.status === 429 && /limit:\s*0\b/.test(m))
    return "Google gives your Gemini key no free use of this model. Clear the model field in Settings → AI (or try gemini-2.5-flash), or turn on billing at aistudio.google.com.";
  if (f.status === 429) return "Your Gemini key has hit Google's free limit for now. Wait a minute and try again.";
  if (f.status === 404) return 'That Gemini model name was not found. Clear the model field in Settings → AI to use the default.';
  if (f.status >= 500) return 'Google Gemini is having trouble right now. Try again in a moment.';
  return `Gemini couldn't read this image${f.message ? ` (${f.message})` : ''}. Try a clearer photo.`;
}
