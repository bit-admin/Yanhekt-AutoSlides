import type { Yanhe2Session } from "../../shared/yanhe2Session";
import { Sealer } from "./resumeSeal";

// The upstream JWT contains private claims (including a password hash). Give
// the SPA a bearer ticket for this Worker, never the upstream credential. A
// distinct key derived from SSO_RESUME_KEY prevents SMS/device blobs and these
// tickets being interchanged. An unconfigured Worker issues no ticket.
const PREFIX = "yh2v1.";
function sessionSealer(secret: string | undefined) {
  return Sealer.from(secret && `yanhe2-session-v1:${secret}`);
}

/**
 * The infosimple fields later Yanhe 2.0 requests need. `playSigningPhone` is
 * the `/play/` URL-signing secret, so it only ever travels sealed.
 */
export interface Yanhe2Profile {
  userId: number;
  tenantId: number;
  playSigningPhone: string;
  /** `realname`, the one field here meant for display. */
  name: string;
}

/** What a ticket opens to, on the Worker only. */
export interface Yanhe2Credential extends Yanhe2Profile {
  jwt: string;
  account: string;
  expiresAt: number;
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
 * matched to the Yanhekt badge. Null without a secret or once expired.
 */
export async function sealYanhe2Session(secret: string | undefined, credential: Yanhe2Credential): Promise<Yanhe2Session | null> {
  const sealer = await sessionSealer(secret);
  const ttl = (credential.expiresAt - Date.now()) / 1000;
  if (!sealer || !credential.account || !Number.isFinite(ttl) || ttl <= 0) return null;
  const sealed: Yanhe2Credential = {
    jwt: credential.jwt,
    account: credential.account,
    expiresAt: credential.expiresAt,
    userId: credential.userId,
    tenantId: credential.tenantId,
    playSigningPhone: credential.playSigningPhone,
    name: credential.name,
  };
  const blob = await sealer.seal(sealed, ttl);
  return { account: credential.account, name: credential.name, expiresAt: credential.expiresAt, ticket: PREFIX + blob };
}

/** expectedAccount comes from the authenticated identity, not the browser's hint. */
export async function openYanhe2Session(secret: string | undefined, ticket: string, expectedAccount: string): Promise<Yanhe2Credential | null> {
  if (!ticket.startsWith(PREFIX)) return null;
  const sealer = await sessionSealer(secret);
  const data = await sealer?.open<Yanhe2Credential>(ticket.slice(PREFIX.length));
  if (!data || data.account !== expectedAccount || !(data.expiresAt > Date.now())) return null;
  if (typeof data.jwt !== "string" || !Number.isInteger(data.userId) || !Number.isInteger(data.tenantId)) return null;
  return data;
}
