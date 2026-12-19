import { API_PATHS } from '@common/serviceUrls';
import { httpFetch } from '@main/infra/http';
import { createLogger } from '@main/infra/logger';
import { apiBaseHeaders, apiOrigin } from './apiHost';

const log = createLogger('ApiCredential');

/** A new credential is asked for when less than this is left. */
const REFRESH_MARGIN_MS = 10 * 60 * 1000;
const VERIFY_TIMEOUT_MS = 15_000;
/**
 * How long a failed credential request is believed: until then every caller
 * for that token gets the same answer without a new verify-token call.
 */
const FAILURE_HOLD_MS = 30_000;

/**
 * Why no request could be sent: no token; the token was refused (Yanhekt said
 * it is not valid, or the API found it malformed); the API answered with a
 * block or challenge page instead of JSON (`blocked`, often a proxy or VPN);
 * the API said it does not serve this account (`account-blocked`); or no
 * credential could be had (no answer, or one that was not a credential).
 */
export type ApiCredentialErrorCode = 'signed-out' | 'rejected' | 'blocked' | 'account-blocked' | 'unavailable';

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

/**
 * `RequestInit` for {@link ApiRequester.apiFetch}. `timeoutMs` bounds each
 * request to the API on its own (a retry after a refused credential gets a
 * fresh one), and never the wait for a credential, which has its own limit.
 */
export interface ApiFetchInit extends RequestInit {
  timeoutMs?: number;
}

/** A request to the API host on behalf of a Yanhekt token. */
export interface ApiRequester {
  /**
   * `path` (from `/`) on the API host, with the credential for `token`, the app
   * User-Agent and the client header. A 401 `credential-required` or a 403
   * `blocked` gets one new credential and one retry. Resolves for any other status; rejects with
   * {@link ApiCredentialError} when no credential can be had (a blocked,
   * account-blocked or unavailable answer is believed for 30 s, so nothing is asked meanwhile),
   * {@link ApiRateLimitError} on a 429 (and, without sending, for the same
   * kind of request until its `Retry-After` has passed), or as `httpFetch`
   * does when no answer came.
   */
  apiFetch(token: string | null | undefined, path: string, init?: ApiFetchInit): Promise<Response>;
}

type Outcome =
  | { kind: 'ok'; credential: string; expiresAt: number }
  | { kind: 'rejected' }
  | { kind: 'blocked' }
  | { kind: 'account-blocked' }
  | { kind: 'unavailable' };

type Failure = Exclude<Outcome, { kind: 'ok' }>;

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
 * token share a single flight. A blocked, account-blocked or unavailable
 * answer is held for 30 s per token, so a down API or a challenge page costs
 * one verify-token call, not one per request.
 *
 * Whether the API blocked a token's account is kept beside the credentials
 * ({@link isAccountBlocked}), in memory only too.
 */
export class ApiCredentialService implements ApiRequester {
  private readonly entries = new Map<string, { credential: string; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<Outcome>>();
  /** token → the last blocked/unavailable answer and when it stops being believed (ms). */
  private readonly failedUntil = new Map<string, { outcome: Failure; until: number }>();
  /** Tokens whose account the API said it blocked, until it answers otherwise. */
  private readonly blockedAccounts = new Set<string>();
  private readonly blockedListeners: Array<() => void> = [];
  /** `token \n kind` → when its 429 wait ends (ms). */
  private readonly heldUntil = new Map<string, number>();
  /**
   * Bumped by every {@link retainOnly}, with the token it kept: a verify-token
   * that started before and is for another token stores nothing when it ends.
   */
  private retainEpoch = 0;
  private retained: string | null = null;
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

  /**
   * A credential for `token`, as {@link credentialFor}, or the reason there is
   * none as an {@link ApiCredentialError} (`signed-out` without a token).
   */
  async requireCredential(token: string | null | undefined): Promise<string> {
    if (!token) throw new ApiCredentialError('signed-out');
    const outcome = await this.ensure(token);
    if (outcome.kind !== 'ok') throw new ApiCredentialError(outcome.kind);
    return outcome.credential;
  }

  /** Asks for a new credential for `token` (unless a failure is still held). Null when none can be had. */
  async refresh(token: string): Promise<string | null> {
    const outcome = await this.request(token);
    return outcome.kind === 'ok' ? outcome.credential : null;
  }

  /** Whether the API's last clear answer for `token` was that its account is blocked. */
  isAccountBlocked(token: string | null): boolean {
    return token !== null && this.blockedAccounts.has(token);
  }

  /** Called when {@link isAccountBlocked} may have changed: a new answer, or another active token. */
  onAccountBlockedChange(listener: () => void): void {
    this.blockedListeners.push(listener);
  }

  private setAccountBlocked(token: string, blocked: boolean): void {
    if (this.blockedAccounts.has(token) === blocked) return;
    if (blocked) this.blockedAccounts.add(token);
    else this.blockedAccounts.delete(token);
    for (const listener of this.blockedListeners) listener();
  }

  /**
   * The active token changed (sign-in, switch, sign-out, account removed):
   * drop every credential but the new token's.
   */
  retainOnly(token: string | null): void {
    this.retainEpoch += 1;
    this.retained = token;
    for (const key of [...this.entries.keys()]) {
      if (key !== token) this.entries.delete(key);
    }
    for (const key of [...this.heldUntil.keys()]) {
      if (key.slice(0, key.indexOf('\n')) !== token) this.heldUntil.delete(key);
    }
    for (const key of [...this.failedUntil.keys()]) {
      if (key !== token) this.failedUntil.delete(key);
    }
    for (const key of [...this.blockedAccounts]) {
      if (key !== token) this.blockedAccounts.delete(key);
    }
    for (const listener of this.blockedListeners) listener();
  }

  async apiFetch(token: string | null | undefined, path: string, init: ApiFetchInit = {}): Promise<Response> {
    if (!token) throw new ApiCredentialError('signed-out');
    const held = `${token}\n${rateLimitKind(path)}`;
    const until = this.heldUntil.get(held) ?? 0;
    if (until > this.now()) throw new ApiRateLimitError(Math.ceil((until - this.now()) / 1000));
    this.heldUntil.delete(held);

    const first = await this.ensure(token);
    if (first.kind !== 'ok') throw new ApiCredentialError(first.kind);

    let res = await this.send(first.credential, path, init);
    if (await isCredentialRefused(res)) {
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

  private send(credential: string, path: string, init: ApiFetchInit): Promise<Response> {
    const { timeoutMs, ...rest } = init;
    const headers = new Headers(rest.headers);
    for (const [name, value] of Object.entries(apiBaseHeaders())) headers.set(name, value);
    headers.set('Authorization', `Bearer ${credential}`);
    let signal = rest.signal ?? undefined;
    if (timeoutMs !== undefined) {
      const deadline = AbortSignal.timeout(timeoutMs);
      signal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    }
    return this.fetchImpl(`${apiOrigin()}${path}`, { ...rest, signal, headers: Object.fromEntries(headers) });
  }

  private ensure(token: string): Promise<Outcome> {
    const held = this.entries.get(token);
    if (held && held.expiresAt - this.now() > REFRESH_MARGIN_MS) {
      return Promise.resolve({ kind: 'ok', ...held });
    }
    return this.request(token);
  }

  /**
   * One verify-token call per token at a time; later callers join it. A
   * blocked, account-blocked or unavailable answer is given again, unasked, for 30 s.
   */
  private request(token: string): Promise<Outcome> {
    const failed = this.failedUntil.get(token);
    if (failed && failed.until > this.now()) return Promise.resolve(failed.outcome);
    this.failedUntil.delete(token);
    const running = this.inflight.get(token);
    if (running) return running;
    const epoch = this.retainEpoch;
    const flight = this.exchange(token)
      .then((outcome) => {
        // The active token changed to another while this was asked: answer
        // the callers waiting on it, but keep nothing for a dropped token.
        const keep = epoch === this.retainEpoch || token === this.retained;
        if (!keep) return outcome;
        if (outcome.kind === 'ok') this.entries.set(token, { credential: outcome.credential, expiresAt: outcome.expiresAt });
        if (outcome.kind === 'rejected' || outcome.kind === 'account-blocked') this.entries.delete(token);
        if (outcome.kind !== 'ok' && outcome.kind !== 'rejected') {
          this.failedUntil.set(token, { outcome, until: this.now() + FAILURE_HOLD_MS });
        }
        // A challenge page or no answer says nothing about the account.
        if (outcome.kind !== 'blocked' && outcome.kind !== 'unavailable') {
          this.setAccountBlocked(token, outcome.kind === 'account-blocked');
        }
        return outcome;
      })
      .finally(() => this.inflight.delete(token));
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
    type Answer = { valid?: unknown; credential?: unknown; expiresAt?: unknown; blocked?: unknown; error?: unknown };
    let body: Answer | null;
    const text = await res.text().catch(() => '');
    try {
      body = JSON.parse(text) as Answer | null;
    } catch {
      body = null;
    }
    if (res.ok && body?.valid === false && body.blocked === true) {
      log.warn('The API does not serve this account');
      return { kind: 'account-blocked' };
    }
    // Yanhekt said the token is not valid, or the API found it malformed.
    if ((res.ok && body?.valid === false) || (res.status === 400 && body?.error === 'bad-token')) {
      return { kind: 'rejected' };
    }
    if (body === null && isBlockPage(res, text)) {
      log.warn(`Credential request answered ${res.status} with a block or challenge page`);
      return { kind: 'blocked' };
    }
    if (
      !res.ok || body?.valid !== true ||
      typeof body.credential !== 'string' || !body.credential ||
      typeof body.expiresAt !== 'number'
    ) {
      log.warn(`Credential request answered ${res.status}`);
      return { kind: 'unavailable' };
    }
    return { kind: 'ok', credential: body.credential, expiresAt: body.expiresAt * 1000 };
  }
}

/** An HTML page, or one Cloudflare marks as a challenge, where the API answers JSON. */
function isBlockPage(res: Response, text: string): boolean {
  if (res.headers.get('cf-mitigated')) return true;
  if ((res.headers.get('content-type') ?? '').includes('text/html')) return true;
  const head = text.trimStart().slice(0, 512).toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.includes('just a moment');
}

/**
 * The API did not take the credential: its one 401 `{ error: "credential-required" }`,
 * or 403 `{ error: "blocked" }` when the account was blocked after the
 * credential was issued (asking for a new one then says so).
 */
async function isCredentialRefused(res: Response): Promise<boolean> {
  if (res.status !== 401 && res.status !== 403) return false;
  try {
    const body = (await res.clone().json()) as { error?: unknown };
    return body?.error === (res.status === 401 ? 'credential-required' : 'blocked');
  } catch {
    return false;
  }
}
