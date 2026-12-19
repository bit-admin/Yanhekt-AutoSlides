import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseError } from '../postProcessing/errorModel';
import { chatCompletionWithImage } from './llmClient';

const request = {
  kind: 'custom' as const,
  baseUrl: 'https://example.com/v1',
  apiKey: 'k',
  model: 'm',
  prompt: 'p',
  base64Images: ['AAAA'],
};

async function send(status: number) {
  const fetchMock = vi.fn(async () => new Response('{}', { status }));
  vi.stubGlobal('fetch', fetchMock);
  const pending = chatCompletionWithImage(request);
  await vi.runAllTimersAsync();
  return { result: await pending, calls: fetchMock.mock.calls.length };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('retries of a refused AI request', () => {
  it('retries a 429 four times, then reports it', async () => {
    const { result, calls } = await send(429);
    expect(calls).toBe(5);
    expect(result).toMatchObject({ ok: false, error: { kind: 'rate_limited', status: 429 } });
  });

  it('takes a 502 as a plain server error, sent once', async () => {
    const { result, calls } = await send(502);
    expect(calls).toBe(1);
    expect(result).toMatchObject({ ok: false, error: { kind: 'server_error', status: 502 } });
    if (result.ok) return;
    expect(parseError({ success: false, error: result.error.message, errorKind: result.error.kind })).toMatchObject({
      type: 'http', retryable: false,
    });
  });
});
