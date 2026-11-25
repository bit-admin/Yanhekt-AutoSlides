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

/** Call only after infosimple has accepted the JWT. Decoding is not verification. */
export async function sealVerifiedYanhe2Session(secret: string | undefined, jwt: string, account: string): Promise<Yanhe2Session | null> {
  if (!account || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)) return null;
  let expiresAt: number;
  try {
    const claims = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
    if ((typeof claims.account !== "string" && typeof claims.account !== "number") || String(claims.account).trim() !== account) return null;
    if (typeof claims.exp !== "number") return null;
    expiresAt = claims.exp * 1000;
  } catch {
    return null;
  }
  const sealer = await sessionSealer(secret);
  const ttl = (expiresAt - Date.now()) / 1000;
  if (!sealer || !Number.isFinite(ttl) || ttl <= 0) return null;
  const blob = await sealer.seal({ jwt, account, expiresAt }, ttl);
  return { account, expiresAt, ticket: PREFIX + blob };
}

/** expectedAccount comes from the authenticated identity, not the browser's hint. */
export async function openYanhe2Session(secret: string | undefined, ticket: string, expectedAccount: string): Promise<string | null> {
  if (!ticket.startsWith(PREFIX)) return null;
  const sealer = await sessionSealer(secret);
  const data = await sealer?.open<{ jwt: string; account: string; expiresAt: number }>(ticket.slice(PREFIX.length));
  return data && data.account === expectedAccount && data.expiresAt > Date.now() ? data.jwt : null;
}
