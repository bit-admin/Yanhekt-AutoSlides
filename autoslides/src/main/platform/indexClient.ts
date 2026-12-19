import { API_PATHS } from '@common/serviceUrls';
import { ApiCredentialError, ApiRateLimitError, type ApiCredentialErrorCode, type ApiRequester } from './apiCredential';

/**
 * The online Index API (`/api/index` on the API host), through
 * {@link ApiRequester}: the app's credential for the caller's token, never
 * the token itself. The answers are the same for everyone.
 */
const INDEX_TIMEOUT_MS = 10_000;
/** Index answers change only when a crawl is uploaded; a few minutes is plenty. */
const INDEX_TTL_MS = 5 * 60 * 1000;

/**
 * An Index error code: the API's own `error`, or `network` when no JSON came
 * back or no credential could be had, `blocked` when a block or challenge page
 * came instead of a credential, `account-blocked` when the API does not serve
 * this account, `sign-in` when there is no token or Yanhekt
 * refused it, `rate-limited` when the API asked the app to wait
 * (`retryAfterSeconds`).
 */
const CREDENTIAL_CODES: Record<ApiCredentialErrorCode, string> = {
  'signed-out': 'sign-in',
  rejected: 'sign-in',
  blocked: 'blocked',
  'account-blocked': 'account-blocked',
  unavailable: 'network',
};

export class IndexError extends Error {
  constructor(readonly code: string, message: string, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = 'IndexError';
  }
}

/** One `/api/index/search` result. */
export interface IndexSearchRow {
  id: string;
  name: string;
  number: string | null;
  term: string | null;
  teachers: string[];
}

export interface IndexSearchAnswer {
  total: number;
  /** The best 200 at most. */
  results: IndexSearchRow[];
}

export class IndexClient {
  private readonly memo = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly api: ApiRequester) {}

  private async get<T>(path: string, token: string): Promise<T> {
    const hit = this.memo.get(path);
    if (hit && Date.now() - hit.at < INDEX_TTL_MS) return hit.value as T;

    let res: Response;
    try {
      res = await this.api.apiFetch(token, `${API_PATHS.index}${path}`, {
        headers: { Accept: 'application/json' },
        timeoutMs: INDEX_TIMEOUT_MS,
      });
    } catch (error) {
      if (error instanceof ApiCredentialError) throw new IndexError(CREDENTIAL_CODES[error.code], error.message);
      if (error instanceof ApiRateLimitError) throw new IndexError('rate-limited', error.message, error.retryAfterSeconds);
      throw new IndexError('network', error instanceof Error ? error.message : String(error));
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new IndexError('network', `HTTP ${res.status}, not JSON`);
    }
    if (!res.ok) {
      const e = body as { error?: string; message?: string };
      throw new IndexError(e.error ?? 'internal', e.message ?? `HTTP ${res.status}`);
    }
    // Only answers are kept; a failure is asked again next time.
    this.memo.set(path, { at: Date.now(), value: body });
    return body as T;
  }

  /** The session ids the Index holds for a course, ascending. `not-found` for a course it does not have. */
  async sessionIds(courseId: string, token: string): Promise<string[]> {
    const data = await this.get<{ sessions?: Array<number | string> }>(
      `/courses/${encodeURIComponent(courseId)}/sessions`,
      token,
    );
    return (data.sessions ?? []).map(String);
  }

  /**
   * `GET /api/index/search`: a word search in one term, or with `term` null an
   * identifier lookup (course id, course link, registrar code) in any term.
   */
  async search(q: string, term: string | null, token: string): Promise<IndexSearchAnswer> {
    const params = new URLSearchParams({ q });
    if (term) params.set('term', term);
    const data = await this.get<{ total?: number; results?: Array<Record<string, unknown>> }>(`/search?${params.toString()}`, token);
    const results = (data.results ?? []).map((r) => ({
      id: String(r.id),
      name: typeof r.name === 'string' ? r.name : '',
      number: r.number == null || r.number === '' ? null : String(r.number),
      term: typeof r.term === 'string' ? r.term : null,
      teachers: Array.isArray(r.teachers) ? r.teachers.filter((t): t is string => typeof t === 'string') : [],
    }));
    return { total: Number(data.total) || results.length, results };
  }

  /** The course with this id, or null when the Index does not have it. */
  async courseById(courseId: string, token: string): Promise<IndexSearchRow | null> {
    const { results } = await this.search(courseId, null, token);
    return results.find((r) => r.id === courseId) ?? null;
  }

  /** The one course with this registrar code (Yanhe 2.0 `kcwybm`), compared whole; null when none or several. */
  async courseByNumber(code: string, token: string): Promise<IndexSearchRow | null> {
    const key = code.trim().toLowerCase();
    const { results } = await this.search(code.trim(), null, token);
    const matches = results.filter((r) => r.number !== null && r.number.trim().toLowerCase() === key);
    return matches.length === 1 ? matches[0] : null;
  }

  /** Test hook: forget memoized answers. */
  clearMemo(): void {
    this.memo.clear();
  }
}
