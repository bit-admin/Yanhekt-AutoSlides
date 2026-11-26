import { isCurrentYanhe2Session, type Yanhe2Session } from "../../../shared/yanhe2Session";

const KEY = "autoslides.yanhe2Session";
/** Bump when the record changes shape. */
const VERSION = 1;

/**
 * On disk: the session itself, as aita's own site keeps its JWT in the
 * browser, plus when this browser received it.
 */
interface StoredRecord extends Yanhe2Session {
  v: number;
  signedInAt: number;
}

function pick(session: Yanhe2Session): Yanhe2Session {
  return {
    account: session.account,
    name: session.name,
    expiresAt: session.expiresAt,
    jwt: session.jwt,
    userId: session.userId,
    tenantId: session.tenantId,
    playSigningPhone: session.playSigningPhone,
  };
}

export function clearYanhe2Session(): void {
  localStorage.removeItem(KEY);
}

/** Like the web's primary sign-in, remember only the current account. */
export function readYanhe2Session(account: string): Yanhe2Session | null {
  if (!account) return null; // primary identity hasn't hydrated yet
  const raw = localStorage.getItem(KEY);
  if (raw === null) return null;
  try {
    const record: unknown = JSON.parse(raw);
    if (isCurrentYanhe2Session(record) && (record as Partial<StoredRecord>).v === VERSION && record.account === account) {
      return pick(record);
    }
  } catch { /* corrupt storage is a signed-out session */ }
  clearYanhe2Session();
  return null;
}

export function saveYanhe2Session(account: string, session: Yanhe2Session): boolean {
  if (!isCurrentYanhe2Session(session) || session.account !== account) return false;
  // Whitelist fields: never serialize the whole login response or CAS state.
  const record: StoredRecord = { v: VERSION, ...pick(session), signedInAt: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
    return true;
  } catch {
    return false; // quota failure must not undo a successful primary sign-in
  }
}
