import { API_PATHS } from '@common/serviceUrls';
import { httpClient, httpFetch, isHttpError } from '@main/infra/http';
import { ConfigService } from '@main/platform/configService';
import { apiBaseHeaders, apiOrigin } from '@main/platform/apiHost';
import { createLogger } from '@main/infra/logger';
import { RateLimiter, type RateLimiterSettings } from './rateLimiter';
import {
  BUILTIN_TEMP_UNAVAILABLE_MODEL,
  parseBuiltinModelResponse,
  parseBuiltinStatus,
  resolveEffectiveAICompletionParams,
  resolveEffectiveAIRequestSettings,
  toAIRequestSettings,
  toBuiltinCompletionParams,
  type AIRequestSettings,
  type BuiltinCompletionParams,
  type BuiltinModelInfo,
  type BuiltinModelState
} from '@common/aiRequestSettings';

const log = createLogger('LLM');

// OpenAI-compatible message format
export interface ContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: {
    url: string;
    detail?: 'low' | 'high' | 'auto';
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface ChatCompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    message: {
      role: string;
      content: string | null;
      /** Agnes / reasoning models may put tokens here instead of content. */
      reasoning_content?: string | null;
    };
    finish_reason: string;
  }[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export type LLMProviderId = 'builtin' | 'copilot' | 'modelscope' | 'other';

// Stable identity for session-exhaustion tracking. For hosted providers this is just
// the provider id; for 'other' we also fold in the base URL so two different custom
// endpoints don't share an exhausted set.
function providerScopeKey(providerId: LLMProviderId, baseUrl: string): string {
  if (providerId === 'other') return `other::${baseUrl}`;
  return providerId;
}

export type LLMErrorKind =
  | 'rate_limited'           // HTTP 429, generic rate limit — auto-retried transparently
  | 'quota_exceeded'         // ModelScope per-model daily quota — chain can retry next model
  | 'auth_failed'            // 401/403 (not cloudflare)
  | 'cloudflare_blocked'     // 403 with Cloudflare challenge page
  | 'timeout'                // ETIMEDOUT / ECONNABORTED
  | 'network'                // ECONNRESET / ENOTFOUND / etc.
  | 'service_unavailable'    // HTTP 503 — backend intentionally down
  | 'ai_paused'              // HTTP 503 `ai_paused` — the built-in AI is switched off; stop, do not retry
  | 'server_error'           // other 5xx
  | 'bad_request'            // other 4xx
  | 'parse_failed'           // response 2xx but body missing choices / has embedded error
  | 'unknown';

export interface LLMError {
  kind: LLMErrorKind;
  status?: number;
  /** The answer's own error code (`error.code`, or `error` when it is a string). */
  code?: string;
  message: string;
  modelAttempted?: string;
  rawProviderMessage?: string;
}

export type LLMResult<T> =
  | { ok: true; value: T; modelUsed: string }
  | { ok: false; error: LLMError };

export interface ChatCompletionRequestInput {
  baseUrl: string;
  apiKey: string;
  messages: ChatMessage[];
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
  /** Whether the reply's text ('' when it has none) is what was asked for; if not, it is asked for once more. */
  isUsable?: (content: string) => boolean;
}

const BUILTIN_FALLBACK_MODEL = 'agnes-2.0-flash';

const QUOTA_EXCEEDED_SIGNATURE = /exceeded today'?s quota for model/i;
const MODEL_INFO_TIMEOUT_MS = 10_000;

// Transport-level retry config for transient rate-limit errors (generic 429).
// ModelScope per-model daily 429 (quota_exceeded) is NOT retried here — the chain handles it.
// HTTP 503 is NOT retried (signals backend intentionally down).
const RATE_LIMIT_RETRY_MAX = 4;          // up to 4 attempts after the initial one
const RATE_LIMIT_RETRY_BASE_MS = 2000;   // 2s base
const RATE_LIMIT_RETRY_MAX_MS = 30000;   // cap single backoff at 30s
const RATE_LIMIT_RETRY_JITTER_MS = 500;  // random jitter added to each backoff
const RATE_LIMIT_RESERVOIR_REFRESH_MS = 60000;

// Some OpenAI-compatible gateways return HTTP 200 with `choices:null` and zero
// usage when the selected model cannot produce a response. Retry once for a
// transient provider hiccup; ModelScope chain handling can then try the next model.
// A reply the caller cannot use (`isUsable`: empty text, no labels) gets the same
// one retry, and so does the built-in AI's 422 `not_classification`, which is that
// case seen by our gateway: the model does not answer the same way every time.
const BAD_REPLY_RETRY_DELAY_MS = 1500;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Parse a Retry-After header value. Supports seconds (integer) and HTTP-date forms.
 * Returns a non-negative ms delay, or null if unparseable.
 */
function parseRetryAfter(headerValue: unknown): number | null {
  if (!headerValue) return null;
  const v = String(headerValue).trim();
  // Integer seconds
  const asInt = Number(v);
  if (Number.isFinite(asInt) && asInt >= 0) return Math.min(asInt * 1000, 300_000);
  // HTTP-date form
  const parsed = Date.parse(v);
  if (!Number.isNaN(parsed)) {
    const delta = parsed - Date.now();
    if (delta > 0) return Math.min(delta, 300_000);
  }
  return null;
}

function computeBackoffMs(attempt: number, retryAfterMs: number | null): number {
  if (retryAfterMs != null) return retryAfterMs;
  const expo = Math.min(RATE_LIMIT_RETRY_BASE_MS * Math.pow(2, attempt - 1), RATE_LIMIT_RETRY_MAX_MS);
  return expo + Math.floor(Math.random() * RATE_LIMIT_RETRY_JITTER_MS);
}

function hasEmbeddedError(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const maybeError = (data as { error?: unknown }).error;
  if (typeof maybeError === 'string' && maybeError.length > 0) return maybeError;
  if (maybeError && typeof maybeError === 'object') {
    const msg = (maybeError as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.length > 0) return msg;
  }
  return null;
}

/** `error.code` of a JSON error body, or `error` itself when it is a string. */
function errorCodeOf(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const error = (data as { error?: unknown }).error;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

function isEmptyChoicesResponse(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const response = data as {
    choices?: unknown;
    usage?: { total_tokens?: unknown; completion_tokens?: unknown; prompt_tokens?: unknown };
    object?: unknown;
    created?: unknown;
  };
  const usage = response.usage;
  const zeroUsage =
    usage &&
    usage.total_tokens === 0 &&
    usage.completion_tokens === 0 &&
    usage.prompt_tokens === 0;
  return response.choices == null && (zeroUsage || response.object === '' || response.created === 0);
}

function isEmptyChoicesError(error: LLMError): boolean {
  return (
    error.kind === 'parse_failed' &&
    (
      error.message.includes('choices:null') ||
      /"choices"\s*:\s*null/.test(error.rawProviderMessage || '')
    )
  );
}

/** The built-in AI's model answered with something other than labels. A 400 with this code is a refused request instead. */
function isNotVerdictError(error: LLMError): boolean {
  return error.status === 422 && error.code === 'not_classification';
}

export type { BuiltinModelInfo, BuiltinModelState };

export class LLMApiService {
  private configService: ConfigService;
  private limiter: RateLimiter;
  // Session-scoped: models that returned quota_exceeded in this app session.
  // Keyed by `${providerScope}::${modelName}`. Cleared on launch and on config changes.
  private exhaustedModels: Set<string> = new Set();
  // Last successful GET /model advertisement. Used only while serviceType is builtin.
  private remoteBuiltinRequestSettings: AIRequestSettings | null = null;
  private remoteBuiltinCompletionParams: BuiltinCompletionParams | null = null;

  constructor(configService: ConfigService) {
    this.configService = configService;
    this.limiter = new RateLimiter(this.limiterSettings(), {
      onDepleted: () => log.info('Rate limit reservoir depleted, waiting for refresh'),
    });
  }

  private resolveLimiterSettings(): AIRequestSettings {
    const config = this.configService.getAIFilteringConfig();
    return resolveEffectiveAIRequestSettings(
      config.serviceType,
      config,
      this.remoteBuiltinRequestSettings
    );
  }

  applyRemoteBuiltinModelInfo(info: BuiltinModelInfo): void {
    this.remoteBuiltinRequestSettings = toAIRequestSettings(info);
    this.remoteBuiltinCompletionParams = toBuiltinCompletionParams(info.requestBody);
    this.updateRateLimitConfig();
  }

  private resolveCompletionParams(): BuiltinCompletionParams {
    const config = this.configService.getAIFilteringConfig();
    return resolveEffectiveAICompletionParams(
      config.serviceType,
      config.requestBody,
      this.remoteBuiltinCompletionParams
    );
  }

  private limiterSettings(): RateLimiterSettings {
    const { rateLimit, maxConcurrent, minTime } = this.resolveLimiterSettings();
    return { maxConcurrent, minTime, perWindow: rateLimit, windowMs: RATE_LIMIT_RESERVOIR_REFRESH_MS };
  }

  /** Queued requests move to the new limits too; running ones finish as they are. */
  updateRateLimitConfig(): void {
    const settings = this.limiterSettings();
    this.limiter.update(settings);
    log.debug('Rate limit config updated', settings);
  }

  getRateLimit(): number {
    return this.resolveLimiterSettings().rateLimit;
  }

  /** Clear the session-scoped exhausted-model set. Called when API URL/key/chain changes. */
  resetExhaustedModels(providerId?: LLMProviderId, baseUrl?: string): void {
    if (!providerId) {
      this.exhaustedModels.clear();
      return;
    }
    const scope = providerScopeKey(providerId, baseUrl || '');
    const prefix = `${scope}::`;
    for (const key of Array.from(this.exhaustedModels)) {
      if (key.startsWith(prefix)) this.exhaustedModels.delete(key);
    }
  }

  /** Read-only view of models currently marked exhausted for the given provider. */
  getExhaustedModels(providerId: LLMProviderId, baseUrl: string): string[] {
    const scope = providerScopeKey(providerId, baseUrl);
    const prefix = `${scope}::`;
    const result: string[] = [];
    for (const key of this.exhaustedModels) {
      if (key.startsWith(prefix)) result.push(key.slice(prefix.length));
    }
    return result;
  }

  private markExhausted(providerId: LLMProviderId, baseUrl: string, model: string): void {
    this.exhaustedModels.add(`${providerScopeKey(providerId, baseUrl)}::${model}`);
  }

  private isExhausted(providerId: LLMProviderId, baseUrl: string, model: string): boolean {
    return this.exhaustedModels.has(`${providerScopeKey(providerId, baseUrl)}::${model}`);
  }

  private isCloudflareBlocked(data: unknown): boolean {
    const dataStr = typeof data === 'string' ? data : JSON.stringify(data);
    return dataStr.includes('<!DOCTYPE') ||
           dataStr.includes('<html') ||
           dataStr.includes('Just a moment') ||
           dataStr.includes('cf-mitigated');
  }

  /**
   * GET /v1/model on the API host: the built-in AI's display name, request
   * settings and whether it is paused. Needs no sign-in, so no credential is
   * sent. A legacy `{ model }` body still works; a 503 or the legacy
   * `TEMP_UNAVAILABLE` model reads as paused (with the fallback settings).
   * @throws Error with 'cloudflareBlocked' or 'fetchFailed'.
   */
  async getBuiltinModelInfo(): Promise<BuiltinModelState> {
    let res: Response;
    let text: string;
    try {
      res = await httpFetch(`${apiOrigin()}${API_PATHS.builtinAi}/model`, {
        headers: { ...apiBaseHeaders(), Accept: 'application/json' },
        signal: AbortSignal.timeout(MODEL_INFO_TIMEOUT_MS),
      });
      text = await res.text();
    } catch (error) {
      log.error('Failed to fetch built-in model info:', error);
      throw new Error('fetchFailed', { cause: error });
    }
    if (this.isCloudflareBlocked(text)) {
      log.error('Received a Cloudflare block or challenge page');
      throw new Error('cloudflareBlocked');
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (res.status === 503) {
      return { ...parseBuiltinModelResponse({}, BUILTIN_FALLBACK_MODEL), status: 'paused', notice: parseBuiltinStatus(data).notice };
    }
    if (!res.ok || data === null) {
      log.error(`Built-in model info answered ${res.status}`);
      throw new Error('fetchFailed');
    }
    const { status, notice } = parseBuiltinStatus(data);
    if (status === 'paused' && (data as { model?: unknown }).model === BUILTIN_TEMP_UNAVAILABLE_MODEL) {
      return { ...parseBuiltinModelResponse({}, BUILTIN_FALLBACK_MODEL), status, notice };
    }
    const info = parseBuiltinModelResponse(data, BUILTIN_FALLBACK_MODEL);
    this.applyRemoteBuiltinModelInfo(info);
    return { ...info, status, notice };
  }

  /**
   * Single axios call + 2xx-body validation. Returns a typed LLMResult. On transient
   * rate-limit kinds, the caller may decide to retry. Unknown axios errors surface a
   * `retryAfterMs` on the error object when the server sent a Retry-After header.
   */
  private async attemptChatCompletion(
    model: string,
    input: ChatCompletionRequestInput
  ): Promise<LLMResult<ChatCompletionResponse> & { retryAfterMs?: number }> {
    const hasImages = input.messages.some(msg =>
      Array.isArray(msg.content) && msg.content.some(item => item.type === 'image_url')
    );

    const headers = input.headers || {
      'Authorization': `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json'
    };

    // Build body from AI requestBody settings. `null` means omit the key entirely —
    // do not re-introduce defaults with `??` (Agnes + max_tokens is why presence matters).
    // Per-call input.maxTokens / temperature still win when explicitly provided.
    const rb = this.resolveCompletionParams();
    const requestBody: Record<string, unknown> = {
      model,
      messages: input.messages
    };
    const maxTokens = input.maxTokens !== undefined ? input.maxTokens : rb.maxTokens;
    if (maxTokens != null) requestBody.max_tokens = maxTokens;
    const temperature = input.temperature !== undefined ? input.temperature : rb.temperature;
    if (temperature != null) requestBody.temperature = temperature;
    if (rb.topP != null) requestBody.top_p = rb.topP;
    // Classification always uses a full JSON response (no SSE consumer).
    // stream is not user-configurable; always send false when present in settings.
    if (rb.stream != null) {
      requestBody.stream = false;
    }
    // Copilot rejects / ignores chat_template_kwargs — never attach them.
    // Other providers: send either enable_thinking or thinking (user choice).
    const serviceType = this.configService.getAIFilteringConfig().serviceType;
    const omitThinking = serviceType === 'copilot';
    const thinkingKey = rb.thinkingKey === 'thinking' ? 'thinking' : 'enable_thinking';
    if (!omitThinking && rb.enableThinking != null) {
      requestBody.chat_template_kwargs = { [thinkingKey]: rb.enableThinking };
    }

    log.debug('Chat completion request', {
      url: `${input.baseUrl}/chat/completions`,
      model,
      hasImages,
      messageCount: input.messages.length,
      bodyKeys: Object.keys(requestBody).filter((k) => k !== 'messages'),
      enableThinking: rb.enableThinking,
      thinkingKey,
      omitThinking,
      maxTokens,
      temperature
    });

    const startTime = Date.now();
    // Hard wall-clock ceiling via AbortController. axios's own `timeout` doesn't
    // reliably fire on half-open TCP / stalled-TLS sockets, so we layer an
    // AbortController watchdog on top. Both mechanisms cooperate: whichever trips
    // first cancels the request, and we always clear the watchdog in `finally`.
    const timeoutMs = input.timeoutMs ?? 60000;
    const controller = new AbortController();
    const watchdog = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await httpClient.post<ChatCompletionResponse>(
        `${input.baseUrl}/chat/completions`,
        requestBody,
        { headers, timeout: timeoutMs, signal: controller.signal }
      );

      const data = response.data as ChatCompletionResponse | undefined;
      const embeddedError = hasEmbeddedError(data);
      const emptyChoicesResponse = isEmptyChoicesResponse(data);
      const choicesMissing =
        !data ||
        typeof data !== 'object' ||
        !Array.isArray((data as ChatCompletionResponse).choices) ||
        (data as ChatCompletionResponse).choices.length === 0;

      if (embeddedError || choicesMissing) {
        log.error('Chat completion returned malformed 2xx', {
          duration: `${Date.now() - startTime}ms`,
          status: response.status,
          embeddedError,
          choicesMissing
        });
        return {
          ok: false,
          error: {
            kind: 'parse_failed',
            status: response.status,
            message: embeddedError || (emptyChoicesResponse
              ? 'Provider returned empty choices (choices:null)'
              : 'Response missing choices array'),
            modelAttempted: model,
            rawProviderMessage:
              typeof data === 'string' ? data : JSON.stringify(data ?? null)
          }
        };
      }

      const firstMessage = data.choices[0]?.message;
      const content = firstMessage?.content;
      const contentEmpty = content == null || (typeof content === 'string' && content.length === 0);
      log.debug('Chat completion response', {
        duration: `${Date.now() - startTime}ms`,
        status: response.status,
        finishReason: data.choices[0]?.finish_reason,
        contentEmpty,
        hasReasoningContent: !!(firstMessage && 'reasoning_content' in firstMessage && firstMessage.reasoning_content)
      });
      return { ok: true, value: data, modelUsed: model };
    } catch (error) {
      log.error('Chat completion failed', { duration: `${Date.now() - startTime}ms`, error });
      const result: LLMResult<ChatCompletionResponse> & { retryAfterMs?: number } = {
        ok: false,
        error: this.classifyError(error, model)
      };
      if (isHttpError(error) && error.response) {
        const retryAfter = parseRetryAfter(
          error.response.headers?.['retry-after'] ?? error.response.headers?.['Retry-After']
        );
        if (retryAfter != null) result.retryAfterMs = retryAfter;
      }
      return result;
    } finally {
      clearTimeout(watchdog);
    }
  }

  /**
   * Make one OpenAI-compatible chat completion request, through the rate limiter.
   * Automatically retries transient rate-limit errors (generic 429) with
   * exponential backoff + jitter, honoring Retry-After when present, and asks once more
   * when a reply is empty or not usable (`input.isUsable`). Retries hold the limiter slot so
   * concurrent callers don't pile on during the backoff.
   *
   * Returns LLMResult — typed errors, never thrown.
   */
  private async makeChatCompletionRequest(
    model: string,
    input: ChatCompletionRequestInput
  ): Promise<LLMResult<ChatCompletionResponse>> {
    return this.limiter.schedule(async () => {
      let rateLimitRetries = 0;
      let badReplyRetried = false;
      for (;;) {
        const result = await this.attemptChatCompletion(model, input);
        if (result.ok) {
          const usable = input.isUsable?.(result.value.choices[0]?.message?.content || '') ?? true;
          // Still unusable the second time: the caller reports what it got.
          if (usable || badReplyRetried) return result;
          badReplyRetried = true;
          await this.waitToAskAgain('unusable reply', model);
          continue;
        }

        const { error } = result;
        if (error.kind === 'rate_limited' && rateLimitRetries < RATE_LIMIT_RETRY_MAX) {
          rateLimitRetries += 1;
          const delay = computeBackoffMs(rateLimitRetries, result.retryAfterMs ?? null);
          log.info(
            `${error.kind} on ${model} — retry ${rateLimitRetries}/${RATE_LIMIT_RETRY_MAX} in ${delay}ms` +
              (result.retryAfterMs != null ? ` (Retry-After honored)` : '')
          );
          await sleep(delay);
          continue;
        }
        const emptyChoices = isEmptyChoicesError(error);
        if ((emptyChoices || isNotVerdictError(error)) && !badReplyRetried) {
          badReplyRetried = true;
          await this.waitToAskAgain(emptyChoices ? 'empty_choices' : 'not_classification', model);
          continue;
        }
        return { ok: false, error };
      }
    });
  }

  private async waitToAskAgain(reason: string, model: string): Promise<void> {
    const delay = BAD_REPLY_RETRY_DELAY_MS + Math.floor(Math.random() * RATE_LIMIT_RETRY_JITTER_MS);
    log.info(`${reason} on ${model} — retrying once in ${delay}ms`);
    await sleep(delay);
  }

  private classifyError(error: unknown, modelAttempted: string): LLMError {
    if (isHttpError(error)) {
      const status = error.response?.status;
      const responseData = error.response?.data;
      const code = errorCodeOf(responseData);
      const rawMessage =
        (responseData && typeof responseData === 'object' &&
          (responseData as { error?: { message?: string } }).error?.message) ||
        (typeof responseData === 'string' ? responseData : undefined) ||
        error.message;

      if (
        error.code === 'ECONNABORTED' ||
        error.code === 'ETIMEDOUT' ||
        error.code === 'ERR_CANCELED' ||
        error.name === 'CanceledError'
      ) {
        return { kind: 'timeout', status, message: error.message, modelAttempted, rawProviderMessage: rawMessage };
      }

      if (status === 429) {
        // Distinguish ModelScope per-model daily quota from generic 429
        const bodyStr = typeof responseData === 'string' ? responseData : JSON.stringify(responseData || '');
        if (QUOTA_EXCEEDED_SIGNATURE.test(bodyStr) || QUOTA_EXCEEDED_SIGNATURE.test(rawMessage || '')) {
          return {
            kind: 'quota_exceeded',
            status,
            message: `Model quota exceeded: ${modelAttempted}`,
            modelAttempted,
            rawProviderMessage: rawMessage
          };
        }
        return { kind: 'rate_limited', status, message: rawMessage || 'Rate limited', modelAttempted, rawProviderMessage: rawMessage };
      }

      if (status === 401 || status === 403) {
        if (status === 403 && this.isCloudflareBlocked(responseData)) {
          return { kind: 'cloudflare_blocked', status, message: 'Cloudflare challenge', modelAttempted };
        }
        return { kind: 'auth_failed', status, code, message: rawMessage || 'Auth failed', modelAttempted, rawProviderMessage: rawMessage };
      }

      if (status === 503 && code === 'ai_paused') {
        return { kind: 'ai_paused', status, code, message: rawMessage || 'The built-in AI is paused', modelAttempted, rawProviderMessage: rawMessage };
      }

      if (status === 503) {
        return {
          kind: 'service_unavailable',
          status,
          message: rawMessage || 'Service Unavailable',
          modelAttempted,
          rawProviderMessage: rawMessage
        };
      }

      if (typeof status === 'number' && status >= 500) {
        return { kind: 'server_error', status, message: rawMessage || `Server error ${status}`, modelAttempted, rawProviderMessage: rawMessage };
      }

      if (typeof status === 'number' && status >= 400) {
        return { kind: 'bad_request', status, code, message: rawMessage || `Bad request ${status}`, modelAttempted, rawProviderMessage: rawMessage };
      }

      if (!error.response) {
        return { kind: 'network', message: error.message, modelAttempted };
      }

      return { kind: 'unknown', status, message: error.message, modelAttempted, rawProviderMessage: rawMessage };
    }

    if (error instanceof Error) {
      return { kind: 'unknown', message: error.message, modelAttempted };
    }
    return { kind: 'unknown', message: 'Unknown error', modelAttempted };
  }

  /**
   * Iterate through a model list, trying each one. On quota_exceeded, mark the model exhausted
   * for this session and try the next. ModelScope empty-choices responses also advance to
   * the next model for this request, but are not marked session-exhausted.
   *
   * Single-model lists behave identically to makeChatCompletionRequest — no chain logic applies.
   */
  async runWithModelChain(
    providerId: LLMProviderId,
    input: ChatCompletionRequestInput,
    models: string[],
    options?: { onModelExhausted?: (model: string) => void }
  ): Promise<LLMResult<ChatCompletionResponse>> {
    if (models.length === 0) {
      return { ok: false, error: { kind: 'unknown', message: 'No models configured' } };
    }

    // Filter out already-exhausted models in this session
    const candidates = models.filter(m => !this.isExhausted(providerId, input.baseUrl, m));
    if (candidates.length === 0) {
      return {
        ok: false,
        error: {
          kind: 'quota_exceeded',
          message: 'all_models_exhausted',
          rawProviderMessage: `All ${models.length} configured model(s) have exceeded today's quota in this session.`
        }
      };
    }

    let lastError: LLMError | null = null;
    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      const nextModel: string | undefined = candidates[i + 1];
      const result = await this.makeChatCompletionRequest(model, input);
      if (result.ok) return result;

      lastError = result.error;
      if (result.error.kind === 'quota_exceeded') {
        this.markExhausted(providerId, input.baseUrl, model);
        options?.onModelExhausted?.(model);
        log.warn(
          nextModel
            ? `${model} quota exceeded, advancing to next in chain: ${nextModel}`
            : `${model} quota exceeded, chain exhausted`
        );
        continue;
      }
      if (providerId === 'modelscope' && isEmptyChoicesError(result.error)) {
        log.warn(
          nextModel
            ? `${model} returned empty choices, advancing to next in chain: ${nextModel}`
            : `${model} returned empty choices, chain exhausted`
        );
        continue;
      }
      // Other errors don't benefit from trying a different model — fail fast.
      return result;
    }

    return { ok: false, error: lastError || { kind: 'unknown', message: 'Chain exhausted without response' } };
  }
}
