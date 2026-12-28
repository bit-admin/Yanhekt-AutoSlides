import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseError } from '../postProcessing/errorModel';
import { configStore } from '../../stores/configStore';
import { createClassifier } from './aiFilteringClient';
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

  const notVerdict = (status = 422) => Response.json({ error: { code: 'not_classification', message: 'x' } }, { status });
  const verdict = () => Response.json({ choices: [{ message: { content: '{"classification":"slide"}' } }] });
  async function answers(...list: Response[]) {
    const fetchMock = vi.fn(async () => list.shift()!);
    vi.stubGlobal('fetch', fetchMock);
    const pending = chatCompletionWithImage(request);
    await vi.runAllTimersAsync();
    return { result: await pending, calls: fetchMock.mock.calls.length };
  }

  it('asks once more when the reply was not a classification (422)', async () => {
    expect(await answers(notVerdict(), verdict())).toMatchObject({ calls: 2, result: { ok: true } });
    expect(await answers(notVerdict(), notVerdict(), verdict())).toMatchObject({
      calls: 2, result: { ok: false, error: { kind: 'bad_request', status: 422, code: 'not_classification' } },
    });
  });

  it('gives one retry in all to an empty reply and a 422, and still has it after a 429', async () => {
    expect((await answers(Response.json({ choices: null }), notVerdict(), verdict())).calls).toBe(2);
    expect(await answers(new Response('{}', { status: 429 }), notVerdict(), verdict())).toMatchObject({ calls: 3, result: { ok: true } });
  });

  it('asks a custom provider once more for a 200 without labels, single and batch', async () => {
    Object.assign(configStore, { aiServiceType: 'custom', aiCustomBaseUrl: 'https://example.com/v1', aiCustomApiKey: 'k', aiCustomModel: 'm' });
    const say = (content: string) => Response.json({ choices: [{ message: { content } }] });
    const classify = async (images: string[], ...list: Response[]) => {
      const fetchMock = vi.fn(async () => list.shift()!);
      vi.stubGlobal('fetch', fetchMock);
      const ai = createClassifier();
      const pending = images.length === 1 ? ai.classifySingleImage(images[0]) : ai.classifyMultipleImages(images);
      await vi.runAllTimersAsync();
      return { result: await pending, calls: fetchMock.mock.calls.length };
    };
    const single = say('{"classification":"slide"}');
    expect(await classify(['A'], say('It is a slide.'), single)).toMatchObject({ calls: 2, result: { success: true } });
    expect(await classify(['A', 'B'], say('{"image_0":"cat"}'), say('{"image_0":"slide"}'))).toMatchObject({ calls: 2, result: { success: true } });
    expect(await classify(['A'], say('no'), say('no'), single)).toMatchObject({ calls: 2, result: { success: false, errorKind: 'parse_failed' } });
    expect((await classify(['A'], say('{"classification":"slide"}'))).calls).toBe(1);
  });

  it('does not repeat a refused request (400) or any other 422', async () => {
    expect((await answers(notVerdict(400), verdict())).calls).toBe(1);
    expect((await answers(new Response('nope', { status: 422 }), verdict())).calls).toBe(1);
  });
});
