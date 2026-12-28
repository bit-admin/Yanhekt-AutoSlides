import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getName: () => 'AutoSlides', getVersion: () => '0.0.0', isPackaged: true } }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { httpClient } from '@main/infra/http';
import { AIFilteringService } from './aiFilteringService';
import { LLMApiService } from './llmApiService';

const config = {
  getAIFilteringConfig: () => ({ serviceType: 'builtin', customProviderId: 'other', customApiBaseUrl: '', customModelChain: [], customModelName: '' }),
};

interface Answer { status: number; data: unknown }
const verdict: Answer = { status: 200, data: { choices: [{ index: 0, message: { role: 'assistant', content: '{"classification":"slide"}' }, finish_reason: 'stop' }] } };
const empty: Answer = { status: 200, data: { choices: null, usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } } };
const notVerdict = (status = 422): Answer => ({ status, data: { error: { code: 'not_classification', message: 'x' } } });

function answerWith(answers: Answer[]) {
  return vi.spyOn(httpClient, 'post').mockImplementation(async () => {
    const { status, data } = answers.shift()!;
    const response = { status, data, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } };
    if (status >= 400) throw new AxiosError(`status ${status}`, 'ERR_BAD_REQUEST', response.config, null, response);
    return response;
  });
}

async function run(...answers: Answer[]) {
  const post = answerWith(answers);
  const pending = new LLMApiService(config as never).runWithModelChain('builtin', {
    baseUrl: 'https://ai.test/v1', apiKey: '', messages: [{ role: 'user', content: 'x' }],
  } as never, ['m'] as never);
  await vi.runAllTimersAsync();
  return { result: await pending, calls: post.mock.calls.length };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a reply that is not a verdict', () => {
  it('is asked for once more (422 not_classification)', async () => {
    expect(await run(notVerdict(), verdict)).toMatchObject({ calls: 2, result: { ok: true } });
    vi.restoreAllMocks();
    expect(await run(notVerdict(), notVerdict(), verdict)).toMatchObject({
      calls: 2, result: { ok: false, error: { kind: 'bad_request', status: 422, code: 'not_classification' } },
    });
  });

  it('shares its one retry with an empty reply', async () => {
    expect(await run(empty, verdict)).toMatchObject({ calls: 2, result: { ok: true } });
    vi.restoreAllMocks();
    expect((await run(empty, notVerdict(), verdict)).calls).toBe(2);
  });

  it('still has its retry after a 429, and leaves the 429 retries alone', async () => {
    const limited: Answer = { status: 429, data: { error: 'rate-limited' } };
    expect(await run(limited, notVerdict(), verdict)).toMatchObject({ calls: 3, result: { ok: true } });
    vi.restoreAllMocks();
    expect(await run(limited, limited, limited, limited, limited, verdict)).toMatchObject({ calls: 5, result: { ok: false, error: { kind: 'rate_limited' } } });
  });

  it('is not repeated for a refused request (400) or another 422', async () => {
    expect((await run(notVerdict(400), verdict)).calls).toBe(1);
    vi.restoreAllMocks();
    expect((await run({ status: 422, data: 'nope' }, verdict)).calls).toBe(1);
  });
});

describe('a 200 without labels, from a custom provider', () => {
  const custom = {
    getAIFilteringConfig: () => ({ serviceType: 'custom', customProviderId: 'other', customApiBaseUrl: 'https://llm.test/v1', customApiKey: 'k', customModelChain: [], customModelName: 'm' }),
    getDistinguishMaybeSlide: () => true,
  };
  const say = (content: string | null): Answer => ({ status: 200, data: { choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] } });

  async function classify(images: string[], ...answers: Answer[]) {
    const post = answerWith(answers);
    const service = new AIFilteringService(custom as never, { getPrompt: () => 'p' } as never, new LLMApiService(custom as never), {} as never);
    const pending = images.length === 1 ? service.classifySingleImage(images[0]) : service.classifyMultipleImages(images);
    await vi.runAllTimersAsync();
    const result = await pending;
    const calls = post.mock.calls.length;
    vi.restoreAllMocks();
    return { result, calls };
  }

  it('is asked for once more: prose, unknown labels, empty text', async () => {
    expect(await classify(['A'], say('It is a slide.'), verdict)).toMatchObject({ calls: 2, result: { success: true, result: { classification: 'slide' } } });
    expect(await classify(['A'], say(''), verdict)).toMatchObject({ calls: 2, result: { success: true } });
    expect(await classify(['A'], say(null), verdict)).toMatchObject({ calls: 2, result: { success: true } });
    expect(await classify(['A', 'B'], say('{"image_0":"cat"}'), say('{"image_0":"slide","image_1":"not_slide"}')))
      .toMatchObject({ calls: 2, result: { success: true, result: { image_0: 'slide', image_1: 'not_slide' } } });
  });

  it('is reported when the second reply has none either, and a good reply is asked for once', async () => {
    expect(await classify(['A'], say('no'), say('no'), verdict)).toMatchObject({ calls: 2, result: { success: false, errorKind: 'parse_failed' } });
    expect((await classify(['A'], verdict)).calls).toBe(1);
  });
});
