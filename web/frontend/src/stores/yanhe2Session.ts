import { isCurrentYanhe2Session, type Yanhe2Session } from "../../../shared/yanhe2Session";

export const YANHE2_SESSION_KEY = "autoslides.yanhe2Session";
const KEY = YANHE2_SESSION_KEY;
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

function readRecord(): Partial<StoredRecord> | null {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return null;
  try {
    const record: unknown = JSON.parse(raw);
    return record && typeof record === "object" ? (record as Partial<StoredRecord>) : null;
  } catch {
    return null;
  }
}

/**
 * Whether `account`'s stored session has run out. Such a record is kept, not
 * read, so the next page load knows to renew it from Keep Me Signed In.
 */
export function hasLapsedYanhe2Session(account: string): boolean {
  if (!account) return false;
  const record = readRecord();
  return record?.v === VERSION && record.account === account
    && typeof record.expiresAt === "number" && record.expiresAt <= Date.now();
}

/** Forget `account`'s run-out session once a renewal has been tried. */
export function clearLapsedYanhe2Session(account: string): void {
  if (hasLapsedYanhe2Session(account)) clearYanhe2Session();
}

/** Like the web's primary sign-in, remember only the current account. */
export function readYanhe2Session(account: string): Yanhe2Session | null {
  if (!account) return null; // primary identity hasn't hydrated yet
  if (localStorage.getItem(KEY) === null) return null;
  const record = readRecord();
  if (record?.v === VERSION && isCurrentYanhe2Session(record) && record.account === account) return pick(record);
  // Corrupt, another account's, or another version: a signed-out session.
  if (!hasLapsedYanhe2Session(account)) clearYanhe2Session();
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
