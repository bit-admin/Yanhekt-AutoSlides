/**
 * Contact Support's two calls. Each sends the token it is given as the
 * Bearer: the browser's own sign-in, or the desktop app's one-off token.
 * Neither needs nor touches the site's sign-in, so plain `fetch`, not
 * `workerFetch` (no sign-in re-check on a 401: it means this token).
 */
import type {
  SupportError,
  SupportIdentity,
  SupportRequest,
  SupportSent,
} from "../../../shared/support";

export type SupportFailure = SupportError | "network";

export type SupportResult<T> = { ok: true; value: T } | { ok: false; error: SupportFailure };

const KNOWN: ReadonlySet<string> = new Set<SupportError>([
  "bad-token",
  "unsupported-account",
  "bad-request",
  "rate-limited",
  "upstream-unavailable",
  "send-failed",
  "unavailable",
]);

async function read<T>(response: Response): Promise<SupportResult<T>> {
  if (response.ok) {
    try {
      return { ok: true, value: (await response.json()) as T };
    } catch {
      return { ok: false, error: "network" };
    }
  }
  if (response.status === 429) return { ok: false, error: "rate-limited" };
  let code: unknown = null;
  try {
    code = ((await response.json()) as { error?: unknown } | null)?.error;
  } catch {
    // Not ours (a proxy's page): judged by the status below.
  }
  if (typeof code === "string" && KNOWN.has(code)) return { ok: false, error: code as SupportError };
  if (response.status === 503) return { ok: false, error: "unavailable" };
  return { ok: false, error: response.status >= 500 ? "send-failed" : "bad-request" };
}

async function call<T>(path: string, token: string, init: RequestInit = {}): Promise<SupportResult<T>> {
  try {
    const response = await fetch(path, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    return await read<T>(response);
  } catch {
    return { ok: false, error: "network" };
  }
}

export function fetchSupportIdentity(token: string): Promise<SupportResult<SupportIdentity>> {
  return call<SupportIdentity>("/api/support/identity", token);
}

export function sendSupportRequest(token: string, request: SupportRequest): Promise<SupportResult<SupportSent>> {
  return call<SupportSent>("/api/support", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}
