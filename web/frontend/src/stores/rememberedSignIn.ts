// "Keep me signed in": the Worker-sealed school sign-in for one account. The
// browser cannot open it; only the Worker that sealed it can. authStore sends
// it back once per page load when the Yanhekt token or the Yanhe 2.0 session
// has died.

const KEY = "autoslides.rememberedSignIn";
/** Bump when the record changes shape. */
const VERSION = 1;

interface StoredRecord {
  v: number;
  account: string;
  sealed: string;
  /** Epoch ms when the Worker sealed it (it stays valid for 30 days). */
  savedAt: number;
}

export function clearRememberedSignIn(): void {
  localStorage.removeItem(KEY);
}

/** The sealed sign-in for `account`, or null. Anything else on disk is dropped. */
export function readRememberedSignIn(account: string): string | null {
  if (!account) return null; // primary identity hasn't hydrated yet
  const raw = localStorage.getItem(KEY);
  if (raw === null) return null;
  try {
    const record = JSON.parse(raw) as Partial<StoredRecord> | null;
    if (record?.v === VERSION && record.account === account && typeof record.sealed === "string" && record.sealed) {
      return record.sealed;
    }
  } catch { /* corrupt storage: forget it */ }
  clearRememberedSignIn();
  return null;
}

export function saveRememberedSignIn(account: string, sealed: string): boolean {
  if (!account || !sealed) return false;
  const record: StoredRecord = { v: VERSION, account, sealed, savedAt: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
    return true;
  } catch {
    return false; // quota failure must not undo a successful sign-in
  }
}
