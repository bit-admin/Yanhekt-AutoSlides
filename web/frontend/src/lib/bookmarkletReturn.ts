/**
 * What a sign-in link hands the login page, read from the query string.
 *
 * Two senders build these links: the bookmarklet (`lib/bookmarklet.ts`), run
 * on www.yanhekt.cn, and the desktop app's "open in the browser" link
 * (`webAppUrl` in the desktop's `serviceUrls.ts`).
 *
 * - Version 2: `?v=2&token=<Yanhekt>` plus either `jwt=<Yanhe 2.0 JWT>` or,
 *   from the bookmarklet only, `yanhe2_error=missing|expired`. The desktop
 *   adds `jwt` when the account has a live Yanhe 2.0 session and otherwise no
 *   Yanhe 2.0 field, so "nothing said about Yanhe 2.0" is not an error.
 * - Legacy: a bare `?token=`, from a bookmark dragged before version 2 or an
 *   older desktop build. Still accepted, with an outdated notice.
 */

export type Yanhe2ReturnState = "found" | "missing" | "expired";

export interface BookmarkletReturn {
  token: string;
  /** The Yanhe 2.0 JWT, or "" when none came. */
  yanhe2: string;
  /** What the bookmarklet found on aita's cookie; null when the sender said nothing. */
  yanhe2State: Yanhe2ReturnState | null;
  /** A bare `?token=` link: an old bookmark or an old desktop build. */
  legacy: boolean;
}

/** Every query key a sign-in link may carry; all are stripped from the address bar. */
export const RETURN_PARAMS = ["v", "token", "jwt", "yanhe2_error"] as const;

export function parseBookmarkletReturn(params: URLSearchParams): BookmarkletReturn | null {
  const token = params.get("token")?.trim();
  if (!token) return null;
  if (!params.has("v")) return { token, yanhe2: "", yanhe2State: null, legacy: true };

  const yanhe2 = extractYanhe2Jwt(params.get("jwt") ?? "");
  if (yanhe2) return { token, yanhe2, yanhe2State: "found", legacy: false };
  const error = params.get("yanhe2_error");
  const yanhe2State = error === "expired" ? "expired" : error === "missing" ? "missing" : null;
  return { token, yanhe2: "", yanhe2State, legacy: false };
}

/**
 * The JWT inside whatever was pasted: the bare JWT, or the whole `_token`
 * cookie value, which wraps it in a URL-encoded, signed Yii envelope.
 */
export function extractYanhe2Jwt(text: string): string {
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // Not URL-encoded (or malformed): search the text as given.
  }
  return /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(decoded)?.[0] ?? "";
}

/** The JWT's `exp` in epoch ms. Decoding is not verification. */
export function yanhe2JwtExpiry(jwt: string): number | null {
  try {
    const payload = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims: unknown = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")));
    const exp = (claims as { exp?: unknown } | null)?.exp;
    return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export type Yanhe2PasteCheck = "empty" | "ok" | "unreadable" | "expired";

/** A shape-and-expiry check of the optional Yanhe 2.0 field, before any request. */
export function checkYanhe2Paste(text: string, now = Date.now()): Yanhe2PasteCheck {
  if (!text.trim()) return "empty";
  const jwt = extractYanhe2Jwt(text.trim());
  if (!jwt) return "unreadable";
  const expiresAt = yanhe2JwtExpiry(jwt);
  if (expiresAt === null) return "unreadable";
  return expiresAt > now ? "ok" : "expired";
}
