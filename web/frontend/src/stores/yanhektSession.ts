export const YANHEKT_SESSION_KEY = "autoslides.yanhektSession";
/**
 * The bare token older builds stored. Deleted unread, never upgraded: those
 * browsers sign in again, which also brings a Yanhe 2.0 session.
 */
const RETIRED_TOKEN_KEY = "autoslides.token";
/** Bump when the record changes shape; a reader skips versions it does not know. */
const VERSION = 1;

export interface YanhektSession {
  account: string;
  token: string;
  /** `/v1/user` nickname at the last check, for display; never identity. */
  name?: string;
  /** Epoch ms of the sign-in that produced the token. */
  signedInAt?: number;
}

interface StoredRecord extends YanhektSession {
  v: number;
}

function parseRecord(raw: string): Partial<StoredRecord> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" ? (value as Partial<StoredRecord>) : null;
  } catch {
    return null;
  }
}

/** Read only the credential. /v1/user, not the account hint on disk, establishes identity. */
export function readYanhektToken(): string | null {
  // Here, not at import: the demo imports this module before it isolates storage.
  localStorage.removeItem(RETIRED_TOKEN_KEY);
  const raw = localStorage.getItem(YANHEKT_SESSION_KEY);
  if (raw === null) return null;
  const record = parseRecord(raw);
  // A newer build's record: not ours to read, and not ours to delete.
  if (record && record.v !== undefined && record.v !== VERSION) return null;
  const token: unknown = record?.token;
  if (typeof token === "string" && /^[a-f\d]{32}$/i.test(token)) return token;
  clearYanhektSession();
  return null;
}

/**
 * The account hint on disk, never identity: it only picks the Keep Me Signed
 * In copy to renew a dead token with, and the renewed /v1/user badge must
 * match it.
 */
export function readYanhektAccount(): string {
  const raw = localStorage.getItem(YANHEKT_SESSION_KEY);
  const record = raw === null ? null : parseRecord(raw);
  if (!record || (record.v !== undefined && record.v !== VERSION)) return "";
  return typeof record.account === "string" ? record.account : "";
}

/** Without `signedInAt`, keep the one already stored for the same token. */
export function saveYanhektSession({ account, token, name, signedInAt }: YanhektSession): void {
  const current = localStorage.getItem(YANHEKT_SESSION_KEY);
  const previous = current === null ? null : parseRecord(current);
  const since = signedInAt ?? (previous?.token === token ? previous.signedInAt : undefined);
  const record: StoredRecord = {
    v: VERSION,
    account,
    token,
    ...(name && { name }),
    ...(typeof since === "number" && { signedInAt: since }),
  };
  const raw = JSON.stringify(record);
  if (current !== raw) localStorage.setItem(YANHEKT_SESSION_KEY, raw);
}

export function clearYanhektSession(): void {
  localStorage.removeItem(YANHEKT_SESSION_KEY);
}
