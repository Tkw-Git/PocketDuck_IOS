// DeepSeek provider: request shape, reply parsing, plain error messages.
import { describe, expect, it } from 'vitest';
import { DEFAULT_DEEPSEEK_MODEL, deepseekBody, deepseekReplyText } from './deepseek';
import { friendlyAiError } from './aiErrors';

describe('DeepSeek request', () => {
  it('sends the prompt, the OCR text and the image as a data URL', () => {
    const b = deepseekBody(DEFAULT_DEEPSEEK_MODEL, 'Read this receipt.', 'TOTAL 16.96', { base64: 'QUJD', mime: 'image/jpeg' });
    expect(b.model).toBe('deepseek-flash');
    expect(b.temperature).toBe(0);
    const content = b.messages[0].content;
    expect(content[0]).toMatchObject({ type: 'text' });
    expect((content[0] as { text: string }).text).toContain('Read this receipt.');
    expect((content[0] as { text: string }).text).toContain('TOTAL 16.96');
    expect(content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } });
  });
  it('can send text without an image', () => {
    const b = deepseekBody('deepseek-flash', 'p', 'TOTAL 1.00', null);
    expect(b.messages[0].content).toHaveLength(1);
  });
  it('no OCR text: prompt only plus image', () => {
    const b = deepseekBody('deepseek-flash', 'p', null, { base64: 'x', mime: 'image/png' });
    expect((b.messages[0].content[0] as { text: string }).text).toBe('p');
  });
  it('reads string or part-list replies', () => {
    expect(deepseekReplyText({ choices: [{ message: { content: '{"kind":"receipt"}' } }] })).toBe('{"kind":"receipt"}');
    expect(deepseekReplyText({ choices: [{ message: { content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] } }] })).toBe('{"a":1}');
    expect(deepseekReplyText({})).toBe('');
  });
});

describe('DeepSeek errors', () => {
  it('bad key, empty balance, rate limit, image not supported, offline', () => {
    expect(friendlyAiError({ provider: 'deepseek', status: 401 })).toMatch(/rejected your key/);
    expect(friendlyAiError({ provider: 'deepseek', status: 402 })).toMatch(/Top up/);
    expect(friendlyAiError({ provider: 'deepseek', status: 429 })).toMatch(/Wait a minute/);
    expect(friendlyAiError({ provider: 'deepseek', status: 400, message: 'This model does not support image' })).toMatch(/can't read images/);
    expect(friendlyAiError({ provider: 'deepseek', status: 503 })).toMatch(/busy/);
    expect(friendlyAiError({ provider: 'deepseek' })).toMatch(/Couldn't reach DeepSeek/);
  });
});
