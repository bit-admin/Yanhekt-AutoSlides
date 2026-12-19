import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_ORIGIN } from '@common/serviceUrls';
import { builtinNoticeText, parseBuiltinStatus } from '@common/aiRequestSettings';

vi.mock('electron', () => ({ app: { getName: () => 'AutoSlides', getVersion: () => '0.0.0', isPackaged: true } }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('@main/infra/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@main/infra/http')>()),
  httpFetch: vi.fn(),
}));

import { httpFetch } from '@main/infra/http';
import { LLMApiService, type LLMResult, type ChatCompletionResponse } from './llmApiService';
import { AIFilteringService } from './aiFilteringService';
import { ApiCredentialError, type ApiCredentialErrorCode } from '@main/platform/apiCredential';
import { hideKey } from '@main/platform/courseIndex/clientKey';

const fetchMock = vi.mocked(httpFetch);
const config = {
  getAIFilteringConfig: () => ({ serviceType: 'builtin', customProviderId: 'other', customApiBaseUrl: '', customModelChain: [], customModelName: '' }),
  getDistinguishMaybeSlide: () => false,
};

const ASSET = {
  model: 'display-model',
  rateLimit: 10,
  maxConcurrent: 1,
  minTime: 6000,
  batchSize: 4,
  requestBody: { maxTokens: 100, temperature: 0, topP: null, stream: false, enableThinking: false, thinkingKey: 'enable_thinking' },
  status: 'available',
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('__AUTOSLIDES_CK__', hideKey('fake-client-key'));
});
afterEach(() => vi.unstubAllGlobals());

describe('parseBuiltinStatus', () => {
  it('reads status and notice; paused also for the legacy model', () => {
    expect(parseBuiltinStatus(ASSET)).toEqual({ status: 'available', notice: null });
    expect(parseBuiltinStatus({ ...ASSET, status: 'paused', notice: { en: ' Back soon ', zh: '稍后恢复', x: 1 } }))
      .toEqual({ status: 'paused', notice: { en: 'Back soon', zh: '稍后恢复' } });
    expect(parseBuiltinStatus({ model: 'TEMP_UNAVAILABLE' })).toEqual({ status: 'paused', notice: null });
    expect(parseBuiltinStatus({ ...ASSET, notice: { en: 'ignored when available' } }).notice).toBeNull();
    expect(parseBuiltinStatus(null)).toEqual({ status: 'available', notice: null });
  });

  it('picks the notice in the UI language, Chinese for zh and English otherwise', () => {
    const notice = { en: 'Back soon', zh: '稍后恢复' };
    expect(builtinNoticeText(notice, 'zh-CN')).toBe('稍后恢复');
    expect(builtinNoticeText(notice, 'en')).toBe('Back soon');
    expect(builtinNoticeText(notice, 'ja')).toBe('Back soon');
    expect(builtinNoticeText({ zh: '只有中文' }, 'ko')).toBe('只有中文');
    expect(builtinNoticeText(null, 'en')).toBe('');
  });
});

describe('LLMApiService.getBuiltinModelInfo', () => {
  const llm = () => new LLMApiService(config as never);

  it('asks /v1/model on the API host with the User-Agent and client header, and no Authorization', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(ASSET));
    const info = await llm().getBuiltinModelInfo();
    expect(info).toMatchObject({ model: 'display-model', batchSize: 4, status: 'available', notice: null });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_ORIGIN}/v1/model`);
    const headers = init?.headers as Record<string, string>;
    expect(headers['X-Client-Key']).toBe('fake-client-key');
    expect(headers['User-Agent']).toMatch(/^AutoSlides\/0\.0\.0 /);
    expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain('authorization');
  });

  it('reads paused with its notice, a 503, and the legacy model as paused', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...ASSET, status: 'paused', notice: { en: 'Back soon' } }));
    expect(await llm().getBuiltinModelInfo()).toMatchObject({ status: 'paused', notice: { en: 'Back soon' } });
    fetchMock.mockResolvedValueOnce(Response.json({ model: 'TEMP_UNAVAILABLE' }, { status: 503 }));
    expect(await llm().getBuiltinModelInfo()).toMatchObject({ status: 'paused' });
    fetchMock.mockResolvedValueOnce(Response.json({ model: 'TEMP_UNAVAILABLE' }));
    expect(await llm().getBuiltinModelInfo()).toMatchObject({ status: 'paused' });
  });

  it('throws cloudflareBlocked for a block page and fetchFailed otherwise', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<!DOCTYPE html><title>Just a moment</title>', { status: 403 }));
    await expect(llm().getBuiltinModelInfo()).rejects.toThrow('cloudflareBlocked');
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(llm().getBuiltinModelInfo()).rejects.toThrow('fetchFailed');
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'x' }, { status: 500 }));
    await expect(llm().getBuiltinModelInfo()).rejects.toThrow('fetchFailed');
  });
});

describe('AIFilteringService, built-in', () => {
  const ok: LLMResult<ChatCompletionResponse> = {
    ok: true,
    modelUsed: 'display-model',
    value: { id: '', object: '', created: 0, model: '', choices: [{ index: 0, message: { role: 'assistant', content: '{"classification":"slide"}' }, finish_reason: 'stop' }] },
  };
  const credentialRequired: LLMResult<ChatCompletionResponse> = {
    ok: false,
    error: { kind: 'auth_failed', status: 401, code: 'credential-required', message: 'x' },
  };
  const paused: LLMResult<ChatCompletionResponse> = {
    ok: false,
    error: { kind: 'ai_paused', status: 503, code: 'ai_paused', message: 'Back soon' },
  };

  function setup(results: Array<LLMResult<ChatCompletionResponse>>) {
    const runs: Array<{ baseUrl: string; headers: Record<string, string> }> = [];
    const llm = {
      runWithModelChain: vi.fn(async (_p: string, input: { baseUrl: string; headers: Record<string, string> }) => {
        runs.push({ baseUrl: input.baseUrl, headers: input.headers });
        return results.shift() ?? ok;
      }),
      getBuiltinModelInfo: vi.fn(async () => ({ ...ASSET, status: 'available', notice: null })),
    };
    let n = 0;
    const credentials = {
      requireCredential: vi.fn(async (token?: string | null): Promise<string> => {
        if (!token) throw new ApiCredentialError('signed-out');
        return 'cred-1';
      }),
      refresh: vi.fn(async () => `cred-${(n += 1) + 1}`),
    };
    const prompts = { getPrompt: () => 'prompt' };
    const service = new AIFilteringService(config as never, prompts as never, llm as never, credentials as never);
    return { service, runs, llm, credentials };
  }

  it('sends the credential, never the token, to the API host\'s /v1', async () => {
    const { service, runs } = setup([ok]);
    const result = await service.classifySingleImage('AAAA', 'yanhekt-token');
    expect(result).toMatchObject({ success: true });
    expect(runs[0].baseUrl).toBe(`${API_ORIGIN}/v1`);
    expect(runs[0].headers).toMatchObject({ Authorization: 'Bearer cred-1', 'X-Client-Key': 'fake-client-key' });
    expect(JSON.stringify(runs)).not.toContain('yanhekt-token');
  });

  it('judges with the prompts of the run it belongs to, whatever Settings says by then', async () => {
    const three = { ok: true as const, value: { choices: [{ message: { content: '{"classification":"may_be_slide_edit"}' } }] }, modelUsed: 'm' };
    const { service, llm } = setup([three, three] as never);
    // Distinguish is off in Settings here; this run started with it on.
    const run = { distinguish: true, single: 'the run prompt', batch: 'b' };
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token', undefined, run)).toMatchObject({ result: { classification: 'may_be_slide_edit' } });
    expect(JSON.stringify(llm.runWithModelChain.mock.calls[0])).toContain('the run prompt');
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ result: { classification: 'not_slide' } });
  });

  it('on 401 credential-required gets a new credential and retries once', async () => {
    const { service, runs, credentials } = setup([credentialRequired, ok]);
    expect(await service.classifyMultipleImages(['AAAA', 'BBBB'], 'yanhekt-token')).toMatchObject({ success: true });
    expect(credentials.refresh).toHaveBeenCalledOnce();
    expect(runs.map((r) => r.headers.Authorization)).toEqual(['Bearer cred-1', 'Bearer cred-2']);
  });

  it('on 403 blocked asks for a new credential, and says the AI is not available when there is none', async () => {
    const blocked: LLMResult<ChatCompletionResponse> = {
      ok: false,
      error: { kind: 'auth_failed', status: 403, code: 'blocked', message: 'x' },
    };
    const { service, runs, credentials } = setup([blocked]);
    credentials.refresh.mockResolvedValueOnce(null as never);
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'account_blocked' });
    expect(credentials.refresh).toHaveBeenCalledOnce();
    expect(runs).toHaveLength(1);
  });

  it('does not retry twice', async () => {
    const { service, runs } = setup([credentialRequired, credentialRequired]);
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'auth_failed' });
    expect(runs).toHaveLength(2);
  });

  it('reports ai_paused as its own kind and drops the cached model info', async () => {
    const { service, llm } = setup([paused, ok]);
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'ai_paused' });
    expect(llm.getBuiltinModelInfo).toHaveBeenCalledTimes(1);
    await service.classifySingleImage('AAAA', 'yanhekt-token');
    expect(llm.getBuiltinModelInfo).toHaveBeenCalledTimes(2);
  });

  it('refuses without a token, and without a credential, before any request, saying why', async () => {
    const { service, runs, credentials } = setup([]);
    expect(await service.classifySingleImage('AAAA')).toMatchObject({ success: false, errorKind: 'sign_in_required' });
    const refused = (code: ApiCredentialErrorCode) => credentials.requireCredential.mockRejectedValueOnce(new ApiCredentialError(code));
    refused('rejected');
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'sign_in_required' });
    refused('blocked');
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'cloudflare_blocked' });
    refused('account-blocked');
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'account_blocked' });
    refused('unavailable');
    expect(await service.classifySingleImage('AAAA', 'yanhekt-token')).toMatchObject({ success: false, errorKind: 'network' });
    expect(runs).toHaveLength(0);
  });
});
