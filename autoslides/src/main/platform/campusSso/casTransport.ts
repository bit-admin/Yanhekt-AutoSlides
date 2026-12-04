/**
 * HTTP transport for the campus CAS flow.
 *
 * The single-shot password login this replaced could get away with joining
 * `Set-Cookie` prefixes into one string and sending that everywhere. The SMS
 * second factor cannot: it spans half a dozen requests across two hosts, and
 * the `/protected/` SMS APIs are stricter than `/cas/login` — they want a real
 * cookie jar, a browser-shaped header set, a tracked `Referer`, an `Origin` on
 * writes, and per-request guard headers.
 *
 * A `CasTransport` therefore owns one login attempt's worth of state: its jar,
 * its referer, and its user agent. Redirects are never auto-followed — the flow
 * inspects every hop's `Location` itself.
 *
 * Durable cookies (the ones CAS marks with an explicit lifetime, which is how
 * "trust this device" is remembered) can be exported for persistence and seeded
 * back on a later attempt. Session cookies are deliberately excluded.
 */
import type { AxiosInstance, AxiosResponse } from 'axios';
import { createHttpClient } from '@main/infra/http';
import { buildGuardHeaders } from './casPayloads';
import type { CasExchange } from './casProbe';
import type { RiskTransport } from './casRisk';
import { describeErrorSafely } from './casDiagnostics';

/** A cookie we are willing to persist between login attempts. */
export interface DurableCookie {
  name: string;
  value: string;
  host: string;
  path: string;
  /** Epoch ms. */
  expiresAt: number;
}

interface JarEntry {
  name: string;
  value: string;
  host: string;
  path: string;
  /** Epoch ms, or null for a session cookie. */
  expiresAt: number | null;
}

/**
 * One Chrome-ish identity for the whole attempt. CAS can bind a flow to the
 * client that started it, so every hop — including the plain password POST —
 * must present the same headers.
 */
/** The campus SSO host, where the risk engine's `device` cookie lives. */
const CAS_HOST = 'sso.bit.edu.cn';

const CLIENT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'sec-ch-ua': '"Chromium";v="139", "Not(A:Brand";v="24", "Google Chrome";v="139"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"macOS"',
};

/**
 * The only hosts whose long-lived cookies are worth keeping between sign-ins.
 *
 * This is a security boundary, not a tidiness one: what `exportDurableCookies`
 * returns can be seeded into a fresh transport — i.e. replayed on the next
 * login (today only Developer → SSO's Trusted Device option does so; sign-in
 * proper keeps no device cookies). Everything in the jar
 * besides the campus SSO session is a *downstream* service's cookie: today the
 * yanhekt callback, tomorrow whatever else a hop passes through. Persisting
 * those would mean replaying a bearer token we never asked to keep.
 *
 * Matching follows `hostMatches`: the host itself or any subdomain of it, so
 * `bit.edu.cn` covers `sso.bit.edu.cn` and a `Domain=.bit.edu.cn` cookie, but
 * not `evilbit.edu.cn`. That is only a boundary because `parseSetCookie`
 * refuses a `Domain` the responding host does not belong to — otherwise the
 * yanhekt callback could simply claim `Domain=bit.edu.cn`.
 */
const DURABLE_COOKIE_HOSTS = ['bit.edu.cn'] as const;

function isDurableHost(host: string): boolean {
  const normalized = host.replace(/^\./, '').toLowerCase();
  return DURABLE_COOKIE_HOSTS.some((allowed) => hostMatches(normalized, allowed));
}

/**
 * The subset of kept cookies that may be replayed: well-formed, unexpired,
 * and on a campus SSO host. Every seed goes through this.
 */
export function keepableDurableCookies(
  cookies: readonly DurableCookie[],
  now = Date.now(),
): DurableCookie[] {
  return cookies.filter(
    (cookie) =>
      !!cookie?.name &&
      !!cookie.host &&
      // Reject NaN explicitly; `NaN <= now` is false and would keep the row.
      Number.isFinite(cookie.expiresAt) &&
      cookie.expiresAt > now &&
      isDurableHost(cookie.host),
  );
}

export interface CasRequestOptions {
  method?: 'GET' | 'POST';
  /** Form-encoded body. Mutually exclusive with `json` and `raw`. */
  form?: URLSearchParams;
  /** JSON body, serialized here. */
  json?: unknown;
  /** Pre-serialized body (the sealed envelope), sent verbatim. */
  raw?: string;
  headers?: Record<string, string>;
  /**
   * Append a millisecond stamp to defeat caching, as the CAS page's own scripts
   * do. Opt-in: it is only safe on URLs whose query we fully control — a ticket
   * redirect, for instance, must be replayed exactly as issued.
   */
  cacheBust?: boolean;
  /** Shorter than the transport's own timeout, for an optional request. */
  timeoutMs?: number;
}

/** The risk engine is optional: a slow one costs the form its token, not the sign-in. */
const RISK_TIMEOUT_MS = 8_000;

export class CasTransport implements RiskTransport {
  private readonly http: AxiosInstance;
  private readonly jar = new Map<string, JarEntry>();
  private referer: string;
  private observer: ((exchange: CasExchange) => void) | null = null;

  constructor(initialReferer: string, timeoutMs = 15_000) {
    this.referer = initialReferer;
    this.http = createHttpClient({
      timeout: timeoutMs,
      maxRedirects: 0,
      // Redirects and CAS's own 4xx rejections are both data to inspect, not
      // exceptions; only transport failures should throw.
      validateStatus: (status) => status >= 200 && status < 500,
      // Cookies are managed here, so never let axios decompress-and-cache
      // anything about them.
      transformResponse: [(data: unknown) => data],
    });
  }

  get userAgent(): string {
    return CLIENT_HEADERS['User-Agent'];
  }

  /** A cookie the campus SSO host holds in this jar, or ''. */
  cookieValue(name: string): string {
    const now = Date.now();
    for (const entry of this.jar.values()) {
      if (entry.name !== name || (entry.expiresAt !== null && entry.expiresAt <= now)) continue;
      if (hostMatches(CAS_HOST, entry.host)) return entry.value;
    }
    return '';
  }

  /** A cookie we make ourselves on the campus SSO host, as the CAS page's script does. */
  setCookie(name: string, value: string, expiresAt: number): void {
    this.jar.set(`${CAS_HOST}|${name}`, { name, value, host: CAS_HOST, path: '/', expiresAt });
  }

  /** POST JSON and parse the JSON answer; throws on a non-2xx answer or bad JSON. */
  async postJson(url: string, body: unknown): Promise<unknown> {
    const response = await this.request(url, { method: 'POST', json: body, timeoutMs: RISK_TIMEOUT_MS });
    if (response.status < 200 || response.status >= 300) throw new Error(`answered ${response.status}`);
    return JSON.parse(typeof response.data === 'string' ? response.data : '') as unknown;
  }

  /** Developer → SSO: see every exchange, raw. Sign-in proper never sets one. */
  observe(observer: (exchange: CasExchange) => void): void {
    this.observer = observer;
  }

  /** Remember where the next request is coming "from". */
  setReferer(url: string): void {
    this.referer = url;
  }

  async request(url: string, options: CasRequestOptions = {}): Promise<AxiosResponse<string>> {
    const method = options.method ?? 'GET';
    const target = method === 'GET' && options.cacheBust ? appendCacheBuster(url) : url;

    const headers: Record<string, string> = {
      ...CLIENT_HEADERS,
      Referer: this.referer,
      ...options.headers,
    };

    const cookieHeader = this.cookieHeaderFor(target);
    if (cookieHeader) headers.Cookie = cookieHeader;

    if (method !== 'GET') {
      headers.Origin = new URL(target).origin;
    }

    // The SMS/captcha APIs sit behind a per-request guard-header check.
    if (isProtectedPath(target)) {
      Object.assign(headers, buildGuardHeaders());
      headers['Sid-Language'] ??= 'zh_CN';
    }

    let body: string | undefined;
    if (options.form) {
      body = options.form.toString();
      headers['Content-Type'] ??= 'application/x-www-form-urlencoded';
    } else if (options.json !== undefined) {
      body = JSON.stringify(options.json);
      headers['Content-Type'] ??= 'application/json';
    } else if (options.raw !== undefined) {
      body = options.raw;
      headers['Content-Type'] ??= 'application/json';
    }

    const startedAt = Date.now();
    let response: AxiosResponse<string>;
    try {
      response = await this.http.request<string>({
        url: target,
        method,
        headers,
        data: body,
        ...(options.timeoutMs !== undefined && { timeout: options.timeoutMs }),
      });
    } catch (error) {
      this.report({ method, url: target, headers, body, options, startedAt, error });
      throw error;
    }

    this.absorbCookies(response, target);
    this.report({ method, url: target, headers, body, options, startedAt, response });
    return response;
  }

  private report(entry: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: string | undefined;
    options: CasRequestOptions;
    startedAt: number;
    response?: AxiosResponse<string>;
    error?: unknown;
  }): void {
    if (!this.observer) return;
    const { options, response } = entry;
    try {
      this.observer({
        method: entry.method,
        url: entry.url,
        requestHeaders: { ...entry.headers },
        requestBody: entry.body,
        requestBodyKind: options.form ? 'form' : options.json !== undefined ? 'json' : options.raw !== undefined ? 'raw' : undefined,
        status: response?.status,
        statusText: response?.statusText,
        responseHeaders: response ? { ...(response.headers as Record<string, unknown>) } : undefined,
        responseBody: response ? (typeof response.data === 'string' ? response.data : String(response.data ?? '')) : undefined,
        error: entry.error === undefined ? undefined : describeErrorSafely(entry.error),
        startedAt: entry.startedAt,
        durationMs: Date.now() - entry.startedAt,
      });
    } catch {
      // An observer must never break the flow it watches.
    }
  }

  /** Cookies for `url`, honouring host and path scope and dropping expired ones. */
  private cookieHeaderFor(url: string): string {
    const { hostname, pathname } = new URL(url);
    const now = Date.now();
    const parts: string[] = [];

    for (const [key, entry] of this.jar) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.jar.delete(key);
        continue;
      }
      if (!hostMatches(hostname, entry.host)) continue;
      if (!pathMatches(pathname, entry.path)) continue;
      parts.push(`${entry.name}=${entry.value}`);
    }

    return parts.join('; ');
  }

  private absorbCookies(response: AxiosResponse, requestUrl: string): void {
    const raw = response.headers['set-cookie'];
    if (!Array.isArray(raw)) return;

    const requestHost = new URL(requestUrl).hostname;
    for (const line of raw) {
      const parsed = parseSetCookie(line, requestHost);
      if (!parsed) continue;
      // Key on host too: sso and the yanhekt callback must not share a jar slot.
      this.jar.set(`${parsed.host}|${parsed.name}`, parsed);
    }
  }

  /**
   * Cookies worth keeping for the next login attempt: those CAS gave an
   * explicit future lifetime *and* that belong to the campus SSO hosts. Session
   * cookies belong to this flow only and are never persisted, and a durable
   * cookie on any other host (the yanhekt callback, an embedded third party) is
   * deliberately left behind — see `DURABLE_COOKIE_HOSTS`.
   */
  exportDurableCookies(): DurableCookie[] {
    const now = Date.now();
    const out: DurableCookie[] = [];
    for (const entry of this.jar.values()) {
      if (entry.expiresAt === null || entry.expiresAt <= now) continue;
      if (!isDurableHost(entry.host)) continue;
      out.push({
        name: entry.name,
        value: entry.value,
        host: entry.host,
        path: entry.path,
        expiresAt: entry.expiresAt,
      });
    }
    return out;
  }

  /** Pre-load previously persisted durable cookies; see `keepableDurableCookies`. */
  seedDurableCookies(cookies: readonly DurableCookie[]): void {
    for (const cookie of keepableDurableCookies(cookies)) {
      this.jar.set(`${cookie.host}|${cookie.name}`, {
        name: cookie.name,
        value: cookie.value,
        host: cookie.host,
        path: cookie.path || '/',
        expiresAt: cookie.expiresAt,
      });
    }
  }
}

function isProtectedPath(url: string): boolean {
  return url.includes('/protected/');
}

function appendCacheBuster(url: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${Date.now()}`;
}

function hostMatches(requestHost: string, cookieHost: string): boolean {
  if (requestHost === cookieHost) return true;
  return requestHost.endsWith(`.${cookieHost}`);
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (cookiePath === '/' || requestPath === cookiePath) return true;
  return requestPath.startsWith(cookiePath.endsWith('/') ? cookiePath : `${cookiePath}/`);
}

interface ParsedCookie {
  name: string;
  value: string;
  host: string;
  path: string;
  expiresAt: number | null;
}

function parseSetCookie(line: string, requestHost: string): ParsedCookie | null {
  const [pair, ...attributes] = line.split(';');
  const eq = pair.indexOf('=');
  if (eq <= 0) return null;

  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  if (!name) return null;

  let host = requestHost;
  let path = '/';
  let expiresAt: number | null = null;
  let maxAge: number | null = null;

  for (const attribute of attributes) {
    const separator = attribute.indexOf('=');
    const key = (separator === -1 ? attribute : attribute.slice(0, separator)).trim().toLowerCase();
    const attributeValue = separator === -1 ? '' : attribute.slice(separator + 1).trim();

    if (key === 'domain' && attributeValue) {
      const domain = attributeValue.replace(/^\./, '').toLowerCase();
      // RFC 6265 §5.3 step 6: a host may only scope a cookie to itself or a
      // parent domain. Anything else is ignored by browsers, and must be here
      // too — `DURABLE_COOKIE_HOSTS` trusts this field.
      if (!hostMatches(requestHost.toLowerCase(), domain)) return null;
      host = domain;
    } else if (key === 'path' && attributeValue) {
      path = attributeValue;
    } else if (key === 'expires' && attributeValue) {
      const parsed = Date.parse(attributeValue);
      if (!Number.isNaN(parsed)) expiresAt = parsed;
    } else if (key === 'max-age' && attributeValue) {
      const seconds = Number(attributeValue);
      if (Number.isFinite(seconds)) maxAge = seconds;
    }
  }

  // Max-Age wins over Expires per RFC 6265, and a non-positive one is a delete.
  if (maxAge !== null) {
    expiresAt = maxAge <= 0 ? Date.now() - 1 : Date.now() + maxAge * 1000;
  }

  return { name, value, host, path, expiresAt };
}
