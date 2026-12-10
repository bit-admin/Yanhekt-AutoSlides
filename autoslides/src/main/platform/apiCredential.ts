import { API_PATHS } from '@common/serviceUrls';
import { httpFetch } from '@main/infra/http';
import { createLogger } from '@main/infra/logger';
import { apiBaseHeaders, apiOrigin } from './apiHost';

const log = createLogger('ApiCredential');

/** A new credential is asked for when less than this is left. */
const REFRESH_MARGIN_MS = 10 * 60 * 1000;
const VERIFY_TIMEOUT_MS = 15_000;

/** Why no request could be sent: no token, the token was refused, or no credential could be had. */
export type ApiCredentialErrorCode = 'signed-out' | 'rejected' | 'unavailable';

export class ApiCredentialError extends Error {
  constructor(readonly code: ApiCredentialErrorCode) {
    super(`API credential ${code}`);
    this.name = 'ApiCredentialError';
  }
}

/**
 * The API host answered 429 for this kind of request, or one did within its
 * `Retry-After` (then nothing was sent). `retryAfterSeconds` is what is left
 * of the wait.
 */
export class ApiRateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super(`API rate limited; retry in ${retryAfterSeconds} s`);
    this.name = 'ApiRateLimitError';
  }
}

/** Wait when a 429 names none (the API's period), and the longest wait believed. */
const DEFAULT_RETRY_AFTER_S = 60;
const MAX_RETRY_AFTER_S = 600;

/** `Retry-After` in whole seconds (delta or HTTP date): 60 when missing or unreadable, at most 600. */
export function retryAfterSeconds(header: string | null, now: number = Date.now()): number {
  const value = header?.trim() ?? '';
  let seconds = NaN;
  if (/^\d+$/.test(value)) seconds = Number(value);
  else if (value) {
    const at = Date.parse(value);
    if (Number.isFinite(at)) seconds = Math.ceil((at - now) / 1000);
  }
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_RETRY_AFTER_S;
  return Math.min(seconds, MAX_RETRY_AFTER_S);
}

/**
 * Which of the API's limits a path counts against (the API limits per
 * account and kind): Index reads, short-link creation, short-link reads.
 * A 429 holds back only requests of the same kind.
 */
export function rateLimitKind(path: string): string {
  const bare = path.split('?')[0];
  if (bare.startsWith(`${API_PATHS.index}/`)) return 'index';
  if (bare === `${API_PATHS.share}/shorten`) return 'shorten';
  if (bare === `${API_PATHS.share}/get` || bare === `${API_PATHS.share}/meta`) return 'share';
  return bare;
}

/** A request to the API host on behalf of a Yanhekt token. */
export interface ApiRequester {
  /**
   * `path` (from `/`) on the API host, with the credential for `token`, the app
   * User-Agent and the client header. A 401 `credential-required` gets one new
   * credential and one retry. Resolves for any other status; rejects with
   * {@link ApiCredentialError} when no credential can be had,
   * {@link ApiRateLimitError} on a 429 (and, without sending, for the same
   * kind of request until its `Retry-After` has passed), or as `httpFetch`
   * does when no answer came.
   */
  apiFetch(token: string | null | undefined, path: string, init?: RequestInit): Promise<Response>;
}

type Outcome =
  | { kind: 'ok'; credential: string; expiresAt: number }
  | { kind: 'rejected' }
  | { kind: 'unavailable' };

export interface ApiCredentialDeps {
  fetch?: typeof httpFetch;
  now?: () => number;
}

/**
 * The app's credential for the API host, one per Yanhekt token, in memory
 * only: never written to config, never sent to a renderer, never logged.
 *
 * `POST /api/verify-token` with the token as its Bearer exchanges it for a
 * credential; every other API call carries the credential as its Bearer.
 * Made sure of on every successful token check and before each API call
 * ({@link credentialFor}: a held one with 10 minutes left is reused); asked
 * for anew only when an API refuses it ({@link refresh}). Requests for one
 * token share a single flight.
 */
export class ApiCredentialService implements ApiRequester {
  private readonly entries = new Map<string, { credential: string; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<Outcome>>();
  /** `token \n kind` → when its 429 wait ends (ms). */
  private readonly heldUntil = new Map<string, number>();
  private readonly fetchImpl: typeof httpFetch;
  private readonly now: () => number;

  constructor(deps: ApiCredentialDeps = {}) {
    this.fetchImpl = deps.fetch ?? httpFetch;
    this.now = deps.now ?? Date.now;
  }

  /** A credential for `token`: the one held while it has 10 minutes left, else a new one. Null when none can be had. */
  async credentialFor(token: string): Promise<string | null> {
    const outcome = await this.ensure(token);
    return outcome.kind === 'ok' ? outcome.credential : null;
  }

  /** Always asks for a new credential for `token`. Null when none can be had. */
  async refresh(token: string): Promise<string | null> {
    const outcome = await this.request(token);
    return outcome.kind === 'ok' ? outcome.credential : null;
  }

  /**
   * The active token changed (sign-in, switch, sign-out, account removed):
   * drop every credential but the new token's.
   */
  retainOnly(token: string | null): void {
    for (const key of [...this.entries.keys()]) {
      if (key !== token) this.entries.delete(key);
    }
    for (const key of [...this.heldUntil.keys()]) {
      if (key.slice(0, key.indexOf('\n')) !== token) this.heldUntil.delete(key);
    }
  }

  async apiFetch(token: string | null | undefined, path: string, init: RequestInit = {}): Promise<Response> {
    if (!token) throw new ApiCredentialError('signed-out');
    const held = `${token}\n${rateLimitKind(path)}`;
    const until = this.heldUntil.get(held) ?? 0;
    if (until > this.now()) throw new ApiRateLimitError(Math.ceil((until - this.now()) / 1000));
    this.heldUntil.delete(held);

    const first = await this.ensure(token);
    if (first.kind !== 'ok') throw new ApiCredentialError(first.kind);

    let res = await this.send(first.credential, path, init);
    if (await isCredentialRequired(res)) {
      log.debug('API credential refused; asking for a new one');
      const second = await this.request(token);
      if (second.kind !== 'ok') throw new ApiCredentialError(second.kind);
      res = await this.send(second.credential, path, init);
    }
    if (res.status === 429) {
      const wait = retryAfterSeconds(res.headers.get('Retry-After'), this.now());
      await res.body?.cancel().catch(() => undefined);
      this.heldUntil.set(held, this.now() + wait * 1000);
      log.warn(`API rate limited (${rateLimitKind(path)}); holding for ${wait} s`);
      throw new ApiRateLimitError(wait);
    }
    return res;
  }

  private send(credential: string, path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    for (const [name, value] of Object.entries(apiBaseHeaders())) headers.set(name, value);
    headers.set('Authorization', `Bearer ${credential}`);
    return this.fetchImpl(`${apiOrigin()}${path}`, { ...init, headers: Object.fromEntries(headers) });
  }

  private ensure(token: string): Promise<Outcome> {
    const held = this.entries.get(token);
    if (held && held.expiresAt - this.now() > REFRESH_MARGIN_MS) {
      return Promise.resolve({ kind: 'ok', ...held });
    }
    return this.request(token);
  }

  /** One verify-token call per token at a time; later callers join it. */
  private request(token: string): Promise<Outcome> {
    const running = this.inflight.get(token);
    if (running) return running;
    const flight = this.exchange(token).finally(() => this.inflight.delete(token));
    this.inflight.set(token, flight);
    return flight;
  }

  private async exchange(token: string): Promise<Outcome> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${apiOrigin()}${API_PATHS.verifyToken}`, {
        method: 'POST',
        headers: { ...apiBaseHeaders(), Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
    } catch (error) {
      log.warn('Credential request failed:', error instanceof Error ? error.message : String(error));
      return { kind: 'unavailable' };
    }
    type Answer = { valid?: unknown; credential?: unknown; expiresAt?: unknown };
    let body: Answer | null;
    try {
      body = (await res.json()) as Answer | null;
    } catch {
      body = null;
    }
    if (res.ok && body?.valid === false) {
      this.entries.delete(token);
      return { kind: 'rejected' };
    }
    if (
      !res.ok || body?.valid !== true ||
      typeof body.credential !== 'string' || !body.credential ||
      typeof body.expiresAt !== 'number'
    ) {
      log.warn(`Credential request answered ${res.status}`);
      return { kind: 'unavailable' };
    }
    const entry = { credential: body.credential, expiresAt: body.expiresAt * 1000 };
    this.entries.set(token, entry);
    return { kind: 'ok', ...entry };
  }
}

/** The API's one 401: `{ error: "credential-required" }`. */
async function isCredentialRequired(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  try {
    const body = (await res.clone().json()) as { error?: unknown };
    return body?.error === 'credential-required';
  } catch {
    return false;
  }
}
