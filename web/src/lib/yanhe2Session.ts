import type { Yanhe2Session } from "../../shared/yanhe2Session";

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

/** The JWT's `account` and expiry. Decoding is not verification: infosimple is. */
export function decodeYanhe2Claims(jwt: string): { account: string; expiresAt: number } | null {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)) return null;
  try {
    const claims = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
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
