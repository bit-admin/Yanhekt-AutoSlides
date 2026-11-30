// The one sender of Yanhekt API requests (cbiz.yanhekt.cn).
//
// Layers, bottom up:
//   IntranetApiTransport  route (intranet / public), retries, timeouts
//   CbizClient (here)     headers, Bearer policy, status rule, catalog
//   CbizEndpoints         one method per endpoint: path, auth, body, envelope type
//   ApiClient / LectureSource / ShareService / CourseCloudStore   decisions
//
// Nothing above this file builds a cbiz URL or header. Exceptions, on purpose:
// the Developer page's API console (`devApiConsole.ts`, it sends what the
// developer typed) and campus SSO (`campusSso/`, owner: do not touch), whose
// CAS callback lands on cbiz as a browser redirect, not an API call.
//
// Media is not here either: recorded and live streams (cvideo, the live
// hosts), mic `.aac` files and COSS images are files, fetched by the video
// proxy and the download services from URLs this layer handed out.
import type { AxiosResponse } from 'axios';
import { getClientSignature } from '@common/crypto';
import { createLogger } from '@main/infra/logger';
import type { IntranetApiTransport } from '@main/platform/intranetApiTransport';
import type { YanhektCatalogSink } from '@main/platform/yanhektCatalog';

const log = createLogger('Cbiz');

export const CBIZ_ORIGIN = 'https://cbiz.yanhekt.cn';

/** The official web client's fixed headers; `Xclient-Signature`/`-Timestamp` are added per request. */
export const YANHEKT_CLIENT_HEADERS: Readonly<Record<string, string>> = {
  "Origin": "https://www.yanhekt.cn",
  "Referer": "https://www.yanhekt.cn/",
  "xdomain-client": "web_user",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.3",
  "Xdomain-Client": "web_user",
  "Xclient-Version": "v1"
};

/**
 * Whether a request carries the account's Bearer.
 * - `bearer`: whenever a token is given (personal data, writes).
 * - `anonymous-ok`: proved to answer without one; the Bearer is left out
 *   when Settings → Network "prefer anonymous requests" is on.
 * - `never`: always without (the current-term tag; sending one gains nothing).
 */
export type CbizAuth = 'bearer' | 'anonymous-ok' | 'never';

/**
 * Which header set goes out. `web-client` is the official web client's
 * (fixed headers + rolling signature); `plain` is the smaller set the note
 * and upload calls have always sent. Kept apart so this refactor changes no
 * request on the wire; unify only after checking the server takes both.
 */
export type CbizHeaderSet = 'web-client' | 'plain';

export interface CbizCall {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** From `/v1/…` or `/v2/…`, query included. */
  path: string;
  /** The account's login token; '' = none. */
  token: string;
  auth: CbizAuth;
  /** A JSON body (also for DELETE, as the web client sends it). */
  json?: Record<string, unknown>;
  /** A multipart body (uploads). */
  form?: FormData;
  /** Default `web-client`. */
  headers?: CbizHeaderSet;
  /** Default 10 s. */
  timeoutMs?: number;
  /**
   * Hand a GET's body to the developer catalog. Default true for
   * `web-client` GETs; the account (`/v1/user`) and notes never go there.
   */
  catalog?: boolean;
}

export class CbizClient {
  private catalogSink: YanhektCatalogSink | null = null;

  constructor(
    private readonly transport: Pick<IntranetApiTransport, 'send'>,
    /** Settings → Network "If possible, send anonymous requests". */
    private readonly preferAnonymous: () => boolean = () => false,
  ) {}

  /** Developer-mode catalog of raw responses. A throw there never fails a request. */
  setCatalogSink(sink: YanhektCatalogSink | null): void {
    this.catalogSink = sink;
  }

  /**
   * Send one call. Answers the HTTP status and the body as received; the
   * envelope (`code`) is the endpoint's to read. A `web-client` call treats
   * any status under 500 as an answer (Yanhekt puts errors in the envelope);
   * a `plain` call answers every status and its endpoint checks for 2xx, as
   * those callers always did.
   */
  async call<T>(c: CbizCall): Promise<{ status: number; body: T }> {
    const set = c.headers ?? 'web-client';
    const headers = set === 'web-client' ? this.webClientHeaders(c) : this.plainHeaders(c);
    // `web-client` names the type only with a JSON body; `plain` always does
    // except on an upload (the multipart boundary is set by the form).
    if (c.json || (set === 'plain' && !c.form)) headers['Content-Type'] = 'application/json';

    const response: AxiosResponse<T> = await this.transport.send<T>({
      method: c.method,
      url: `${CBIZ_ORIGIN}${c.path}`,
      headers,
      ...(c.json ? { data: c.json } : c.form ? { data: c.form, maxBodyLength: Infinity } : {}),
      timeout: c.timeoutMs ?? 10000,
      validateStatus: set === 'web-client' ? (status: number) => status < 500 : () => true,
    });

    if (c.method === 'GET' && set === 'web-client' && c.catalog !== false) this.noteCatalog(c.path, response.data);
    return { status: response.status, body: response.data };
  }

  private sendsBearer(c: CbizCall): boolean {
    if (!c.token || c.auth === 'never') return false;
    return !(c.auth === 'anonymous-ok' && this.preferAnonymous());
  }

  private webClientHeaders(c: CbizCall): Record<string, string> {
    const headers: Record<string, string> = { ...YANHEKT_CLIENT_HEADERS };
    headers["Xclient-Signature"] = getClientSignature();
    headers["Xclient-Timestamp"] = Math.floor(Date.now() / 1000).toString();
    if (this.sendsBearer(c)) headers["Authorization"] = `Bearer ${c.token}`;
    return headers;
  }

  private plainHeaders(c: CbizCall): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      Origin: 'https://www.yanhekt.cn',
      Referer: 'https://www.yanhekt.cn/',
      'Xdomain-Client': 'web_user',
    };
    if (this.sendsBearer(c)) headers.Authorization = `Bearer ${c.token}`;
    return headers;
  }

  private noteCatalog(path: string, body: unknown): void {
    if (!this.catalogSink) return;
    try {
      this.catalogSink.observe(`${CBIZ_ORIGIN}${path}`, body);
    } catch (error: unknown) {
      log.warn('Yanhekt catalog update failed:', error);
    }
  }
}
