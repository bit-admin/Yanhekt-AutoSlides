/**
 * yanhekt.cn API helpers: request-header construction + token verification.
 *
 * The signature itself lives in yanhektSignature.ts (kept byte-compatible with
 * the desktop app); the header set here follows
 * autoslides/src/main/platform/apiClient.ts.
 */
import { getClientSignature } from "./yanhektSignature";
import { fetchUpstream, isUpstreamFailure } from "./upstream";
import type { YanhektUser } from "../../shared/login";

const BASE_HEADERS: Record<string, string> = {
  Origin: "https://www.yanhekt.cn",
  Referer: "https://www.yanhekt.cn/",
  "xdomain-client": "web_user",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.3",
  "Xdomain-Client": "web_user",
  "Xclient-Version": "v1",
};

export type YanhektUserData = YanhektUser;

/**
 * Yanhekt login tokens are always 32 hex characters. Routes that take one
 * reject anything else before any cache lookup or upstream hop. A format check
 * only: a well-formed but expired token passes.
 */
export const LOGIN_TOKEN_RE = /^[0-9a-f]{32}$/i;

/**
 * Headers for an upstream cbiz.yanhekt.cn request. Pass `null` to omit the
 * Authorization header (some endpoints, e.g. /v1/tag/list, are unauthenticated).
 */
export function upstreamHeaders(token: string | null): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const headers = { ...BASE_HEADERS };
  headers["Xclient-Signature"] = getClientSignature();
  headers["Xclient-Timestamp"] = timestamp;
  if (token !== null) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

/** Create request headers carrying the timestamped signature + bearer token. */
export function createHeaders(token: string): Record<string, string> {
  return upstreamHeaders(token);
}

/** Verify a token against /v1/user; returns validity + extracted user info. */
export async function verifyToken(
  token: string,
  signal?: AbortSignal,
): Promise<{ valid: boolean; userData: YanhektUserData | null }> {
  try {
    const headers = createHeaders(token);
    const response = await fetch("https://cbiz.yanhekt.cn/v1/user", { headers, signal });
    const data = (await response.json()) as { code: number | string; data?: any };

    const isValid = data.code === 0 || data.code === "0";
    if (isValid && data.data) {
      return {
        valid: true,
        userData: {
          badge: data.data.badge || "",
          nickname: data.data.nickname || "",
          gender: data.data.gender || 3,
          phone: data.data.phone || "",
        },
      };
    }
    return { valid: false, userData: null };
  } catch {
    return { valid: false, userData: null };
  }
}

/** What Yanhekt said about a token: its account, a refusal, or nothing at all. */
export type AccountCheck =
  | { kind: "account"; badge: string; nickname: string }
  | { kind: "refused" }
  | { kind: "unreachable" };

/**
 * Look a token's account up on `/v1/user`, telling a refused token (Yanhekt
 * answered with a non-zero code, or with no badge) from one that could not be
 * checked (network, timeout, not JSON). `fetchFn` is for tests.
 */
export async function checkAccount(
  token: string,
  options: { caller?: AbortSignal; timeoutMs: number },
  fetchFn: typeof fetch = fetch,
): Promise<AccountCheck> {
  const response = await fetchUpstream(
    (signal) => fetchFn("https://cbiz.yanhekt.cn/v1/user", { headers: createHeaders(token), signal }),
    options,
  );
  if (isUpstreamFailure(response)) return { kind: "unreachable" };
  let data: { code?: number | string; data?: { badge?: unknown; nickname?: unknown } } | null;
  try {
    data = (await response.json()) as typeof data;
  } catch {
    return { kind: "unreachable" };
  }
  if (!data || typeof data !== "object" || data.code === undefined) return { kind: "unreachable" };
  if (data.code !== 0 && data.code !== "0") return { kind: "refused" };
  const badge = typeof data.data?.badge === "string" ? data.data.badge.trim() : String(data.data?.badge ?? "").trim();
  if (!badge) return { kind: "refused" };
  const nickname = typeof data.data?.nickname === "string" ? data.data.nickname : "";
  return { kind: "account", badge, nickname };
}
