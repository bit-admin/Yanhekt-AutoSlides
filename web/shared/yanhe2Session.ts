// A Yanhe 2.0 (aita.yanhekt.cn) session as the browser keeps it. Like aita's
// own site, which keeps its JWT in the browser, the SPA holds the session
// itself; the Worker only obtains it during a campus sign-in. The account and
// expiry are hints for local selection, never proof of identity for the Worker.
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
