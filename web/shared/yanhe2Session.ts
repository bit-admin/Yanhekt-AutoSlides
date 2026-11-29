// A Yanhe 2.0 (aita.yanhekt.cn) session as the browser keeps it. Like aita's
// own site, which keeps its JWT in the browser, the SPA holds the session
// itself; the Worker obtains it during a campus sign-in and forwards it to
// aita through /api/yanhe2, keeping no copy. The account and expiry are hints
// for local selection, never proof of identity for the Worker.
export interface Yanhe2Session {
  /** The JWT's `account` (student number), matched to the Yanhekt badge at sign-in. */
  account: string;
  /** infosimple `realname`, for display; may be empty. */
  name: string;
  expiresAt: number; // epoch ms, the JWT's `exp`
  /** The bearer credential aita issued, sent as `Authorization: Bearer`. */
  jwt: string;
  /** infosimple `id`: the aita user id (`user_id` on aita reads, `/play/` signing). */
  userId: number;
  tenantId: number;
  /** infosimple `phone`: the `/play/` URL-signing input. Never log it. */
  playSigningPhone: string;
}

const JWT = /^[\w-]+\.[\w-]+\.[\w-]+$/;

export function isCurrentYanhe2Session(value: unknown): value is Yanhe2Session {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<Yanhe2Session>;
  return typeof session.account === "string" && session.account.trim() !== ""
    && typeof session.name === "string"
    && typeof session.expiresAt === "number" && Number.isFinite(session.expiresAt) && session.expiresAt > Date.now()
    && typeof session.jwt === "string" && JWT.test(session.jwt)
    && Number.isInteger(session.userId) && (session.userId as number) > 0
    && Number.isInteger(session.tenantId)
    && typeof session.playSigningPhone === "string";
}

/** The infosimple fields later Yanhe 2.0 requests need. */
export interface Yanhe2Profile {
  userId: number;
  tenantId: number;
  playSigningPhone: string;
  /** `realname`, the one field here meant for display. */
  name: string;
}

/** Read the `{code:200, params}` envelope of infosimple. Null when it says no. */
export function parseInfoSimple(body: unknown): Yanhe2Profile | null {
  if (!body || typeof body !== "object") return null;
  const { code, params } = body as Record<string, unknown>;
  if (code !== 200 || !params || typeof params !== "object") return null;
  const { id, tenant_id: tenantId, phone, realname } = params as Record<string, unknown>;
  const userId = Number(id);
  const tenant = Number(tenantId);
  if (!Number.isInteger(userId) || userId <= 0 || tenant !== 21) return null;
  return {
    userId,
    tenantId: tenant,
    playSigningPhone: typeof phone === "string" ? phone : "",
    name: typeof realname === "string" ? realname.trim().slice(0, 64) : "",
  };
}

/** base64url → UTF-8 text with `atob`, which both the Worker and the browser have. */
function decodeBase64Url(part: string): string {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** The JWT's `account` and expiry. Decoding is not verification: infosimple is. */
export function decodeYanhe2Claims(jwt: string): { account: string; expiresAt: number } | null {
  if (!JWT.test(jwt)) return null;
  try {
    const claims = JSON.parse(decodeBase64Url(jwt.split(".")[1]));
    const account = typeof claims.account === "string" || typeof claims.account === "number"
      ? String(claims.account).trim()
      : "";
    if (!account || typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) return null;
    return { account, expiresAt: claims.exp * 1000 };
  } catch {
    return null;
  }
}

/**
 * Call only after infosimple has accepted the JWT and its account has been
 * matched to the Yanhekt badge. Null once expired. Fields are listed so
 * nothing else from the sign-in rides along.
 */
export function buildYanhe2Session(jwt: string, account: string, expiresAt: number, profile: Yanhe2Profile): Yanhe2Session | null {
  if (!account || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  return {
    account,
    name: profile.name,
    expiresAt,
    jwt,
    userId: profile.userId,
    tenantId: profile.tenantId,
    playSigningPhone: profile.playSigningPhone,
  };
}
