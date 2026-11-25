// Browser-visible part of a Worker-verified Yanhe 2.0 session. The account and
// expiry are hints for local selection, never proof of identity for the Worker.
export interface Yanhe2Session {
  account: string;
  /** infosimple `realname`, for display; may be empty. */
  name: string;
  expiresAt: number; // epoch ms
  ticket: string;
}

export function isCurrentYanhe2Session(value: unknown): value is Yanhe2Session {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<Yanhe2Session>;
  return typeof session.account === "string" && session.account.trim() !== ""
    && typeof session.name === "string"
    && typeof session.expiresAt === "number" && Number.isFinite(session.expiresAt) && session.expiresAt > Date.now()
    && typeof session.ticket === "string" && /^yh2v1\.[A-Za-z0-9_-]+$/.test(session.ticket);
}
