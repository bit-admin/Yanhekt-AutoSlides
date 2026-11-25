import { isCurrentYanhe2Session, type Yanhe2Session } from "../../../shared/yanhe2Session";

const KEY = "autoslides.yanhe2Session";

export function clearYanhe2Session(): void {
  localStorage.removeItem(KEY);
}

/** Like the web's primary sign-in, remember only the current account. */
export function readYanhe2Session(account: string): Yanhe2Session | null {
  if (!account) return null; // primary identity hasn't hydrated yet
  const raw = localStorage.getItem(KEY);
  if (raw === null) return null;
  try {
    const session: unknown = JSON.parse(raw);
    if (isCurrentYanhe2Session(session) && session.account === account) return session;
  } catch { /* corrupt storage is a signed-out session */ }
  clearYanhe2Session();
  return null;
}

export function saveYanhe2Session(account: string, session: Yanhe2Session): boolean {
  if (!isCurrentYanhe2Session(session) || session.account !== account) return false;
  // Whitelist fields: never serialize the whole login response or CAS state.
  const { expiresAt, ticket } = session;
  try {
    localStorage.setItem(KEY, JSON.stringify({ account, expiresAt, ticket }));
    return true;
  } catch {
    return false; // quota failure must not undo a successful primary sign-in
  }
}
