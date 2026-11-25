import { isCurrentYanhe2Session, type Yanhe2Session } from "../../../shared/yanhe2Session";

const KEY = "autoslides.yanhe2Session";
/** Bump when the record changes shape. */
const VERSION = 1;

/** On disk: the Worker's session plus when this browser received it. */
interface StoredRecord extends Yanhe2Session {
  v: number;
  signedInAt: number;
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
      return { account: record.account, name: record.name, expiresAt: record.expiresAt, ticket: record.ticket };
    }
  } catch { /* corrupt storage is a signed-out session */ }
  clearYanhe2Session();
  return null;
}

export function saveYanhe2Session(account: string, session: Yanhe2Session): boolean {
  if (!isCurrentYanhe2Session(session) || session.account !== account) return false;
  // Whitelist fields: never serialize the whole login response or CAS state.
  const record: StoredRecord = {
    v: VERSION,
    account,
    name: session.name,
    expiresAt: session.expiresAt,
    ticket: session.ticket,
    signedInAt: Date.now(),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
    return true;
  } catch {
    return false; // quota failure must not undo a successful primary sign-in
  }
}
