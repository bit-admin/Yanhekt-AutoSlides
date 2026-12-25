// Fetch-based LLM chat-completions transport for AI filtering.
// Ported from autoslides/src/main/ai/llmApiService.ts, simplified for the web:
// one or more images per request, one provider request shape (OpenAI-compatible),
// no model-chain fallback and no Bottleneck — a module-level promise chain
// serializes requests with a fixed spacing instead.
//
// Retry contract (kept from desktop): a 429 is retried here with exponential
// backoff honoring Retry-After; the pipeline above must NOT re-retry it. An
// empty-choices 2xx, a reply the caller cannot use (`isUsable`: no labels), or
// the builtin AI's 422 `not_classification` (the same, seen by its service) gets
// one retry. Every other status fails fast.

import { createLogger } from '../logger';
import { workerFetch } from '../workerFetch';

const log = createLogger('LLMClient');

export type AIErrorKind =
  | 'rate_limited'
  | 'auth_failed'
  | 'cloudflare_blocked'
  | 'timeout'
  | 'network'
  | 'service_unavailable'
  | 'server_error'
  | 'bad_request'
  | 'parse_failed'
  | 'unknown';

export interface LLMError {
  kind: AIErrorKind;
  status?: number;
  /** The answer's own error code (`error.code`). */
  code?: string;
  message: string;
  /** Parsed Retry-After delay (ms), when the provider sent one on a 429. */
  retryAfterMs?: number;
}

export type LLMResult = { ok: true; content: string } | { ok: false; error: LLMError };

/**
 * One classification request. The builtin AI takes only the images (this
 * site's Worker writes the prompt and the parameters); a custom provider gets
 * the whole chat-completions body from here.
 */
export type ChatImageRequest =
  | {
      kind: 'builtin';
      /** The signed-in Yanhekt token. */
      token: string;
      /** `single` answers `{ classification }`, `batch` answers `{ image_N }`. */
      mode: 'single' | 'batch';
      /** Raw base64 PNGs (no data: prefix), in order. */
      base64Images: string[];
    }
  | {
      kind: 'custom';
      /** Provider base URL without trailing slash; '/chat/completions' is appended. */
      baseUrl: string;
      apiKey: string;
      model: string;
      prompt: string;
      /** Raw base64 PNGs (no data: prefix), in the order the prompt numbers them. */
      base64Images: string[];
    };

const REQUEST_TIMEOUT_MS = 60_000;
/** Minimum gap between request starts (desktop `minTime` default). */
const MIN_REQUEST_SPACING_MS = 6_000;
const MAX_TRANSPORT_RETRIES = 4;
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_MAX_MS = 30_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// --- Sequential queue with spacing ---

let queueTail: Promise<void> = Promise.resolve();
let lastRequestStart = 0;

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(async () => {
    const wait = lastRequestStart + MIN_REQUEST_SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestStart = Date.now();
    return task();
  });
  queueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// --- Error helpers ---

function looksLikeCloudflareChallenge(body: string): boolean {
  const lower = body.slice(0, 2000).toLowerCase();
  return (
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    lower.includes('just a moment') ||
    lower.includes('cf-mitigated')
  );
}

function errorCodeOf(body: string): string | undefined {
  try {
    const code = (JSON.parse(body) as { error?: { code?: unknown } } | null)?.error?.code;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** A useless reply worth asking for once more. A 400 `not_classification` is a refused request instead. */
function isBadReply({ kind, status, code, message }: LLMError): boolean {
  return (kind === 'parse_failed' && message === 'EMPTY_CHOICES') || (status === 422 && code === 'not_classification');
}

function classifyHttpError(status: number, body: string): LLMError {
  const message = `HTTP ${status}: ${body.slice(0, 300)}`;
  if (status === 429) return { kind: 'rate_limited', status, message };
  if (status === 401) return { kind: 'auth_failed', status, message };
  if (status === 403) {
    return looksLikeCloudflareChallenge(body)
      ? { kind: 'cloudflare_blocked', status, message: 'Blocked by Cloudflare challenge' }
      : { kind: 'auth_failed', status, message };
  }
  if (status === 503) return { kind: 'service_unavailable', status, message };
  if (status >= 500) return { kind: 'server_error', status, message };
  return { kind: 'bad_request', status, code: errorCodeOf(body), message };
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}

function backoffDelay(attempt: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null) return Math.min(retryAfterMs, BACKOFF_MAX_MS);
  const base = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_MAX_MS);
  return base + Math.random() * 500;
}

// --- Chat completions ---

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }> | null;
  error?: { message?: string };
}

async function attemptChatCompletion(req: ChatImageRequest): Promise<LLMResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = req.kind === 'builtin'
      ? await workerFetch(BUILTIN_CLASSIFY_URL, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${req.token}` },
          body: JSON.stringify({ mode: req.mode, images: req.base64Images }),
        })
      : await fetch(`${req.baseUrl}/chat/completions`, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${req.apiKey}` },
          // Match Electron AI requestBody defaults (not user-configurable on web):
          // max_tokens/temperature/stream sent; top_p omitted; thinking forced off
          // so Agnes-style models don't burn the token budget on reasoning_content.
          body: JSON.stringify({
            model: req.model,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: req.prompt },
                  ...req.base64Images.map((image) => ({
                    type: 'image_url',
                    image_url: { url: `data:image/png;base64,${image}`, detail: 'low' },
                  })),
                ],
              },
            ],
            max_tokens: 100,
            temperature: 0,
            stream: false,
            chat_template_kwargs: { enable_thinking: false },
          }),
        });
  } catch (error) {
    const aborted = controller.signal.aborted;
    return {
      ok: false,
      error: {
        kind: aborted ? 'timeout' : 'network',
        message: aborted
          ? `Request timed out after ${REQUEST_TIMEOUT_MS}ms`
          : error instanceof Error
            ? error.message
            : String(error),
      },
    };
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const error = classifyHttpError(response.status, body);
    const retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'));
    return { ok: false, error: retryAfterMs !== null ? { ...error, retryAfterMs } : error };
  }

  let data: ChatCompletionResponse;
  try {
    data = (await response.json()) as ChatCompletionResponse;
  } catch {
    return { ok: false, error: { kind: 'parse_failed', message: 'Provider returned non-JSON response' } };
  }
  if (data.error?.message) {
    return { ok: false, error: { kind: 'parse_failed', message: data.error.message } };
  }
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.length === 0) {
    // Signalled distinctly so the retry loop can give empty responses one more try.
    return { ok: false, error: { kind: 'parse_failed', message: 'EMPTY_CHOICES' } };
  }
  return { ok: true, content };
}

/**
 * One classification request. Queued (sequential, spaced) and transparently
 * retried on a 429, and once on a reply that is empty or that `isUsable`
 * refuses; a second unusable reply is returned for the caller to report.
 */
export function chatCompletionWithImage(
  req: ChatImageRequest,
  isUsable: (content: string) => boolean = () => true,
): Promise<LLMResult> {
  return enqueue(async () => {
    let badReplyRetried = false;
    let attempt = 0;
    for (;;) {
      const result = await attemptChatCompletion(req);
      if (result.ok) {
        if (badReplyRetried || isUsable(result.content)) return result;
        badReplyRetried = true;
        log.warn('Reply was not a classification, retrying once');
        await sleep(1000);
        continue;
      }

      const { kind } = result.error;
      if (kind === 'rate_limited' && attempt < MAX_TRANSPORT_RETRIES) {
        const delay = backoffDelay(attempt, result.error.retryAfterMs ?? null);
        log.warn(`${kind} (attempt ${attempt + 1}/${MAX_TRANSPORT_RETRIES}), retrying in ${Math.round(delay)}ms`);
        await sleep(delay);
        attempt += 1;
        continue;
      }
      if (isBadReply(result.error) && !badReplyRetried) {
        badReplyRetried = true;
        log.warn(`${kind === 'parse_failed' ? 'Empty choices in response' : 'Reply was not a classification'}, retrying once`);
        await sleep(1000);
        continue;
      }
      return result;
    }
  });
}

// Built-in service: same-origin, this site's Worker. The browser sends only
// the images ({ mode, images }); the Worker writes the prompt and the
// completion parameters and passes the request to its AI service. The answer
// is a chat-completions body like a custom provider's.
export const BUILTIN_CLASSIFY_URL = '/api/ai/classify';
