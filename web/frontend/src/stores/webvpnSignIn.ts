// "Keep me signed in" for the WebVPN edition's own sign-in: only the choice and
// the account it was made for. There is no secret to keep, because the campus
// session is WebVPN's; without a live one this record signs nobody in.

const KEY = "autoslides.webvpnSignIn";
/** Bump when the record changes shape. */
const VERSION = 1;

/** The account to sign in again through WebVPN, or "". */
export function readWebvpnSignIn(): string {
  try {
    const record = JSON.parse(localStorage.getItem(KEY) ?? "null") as { v?: unknown; account?: unknown } | null;
    return record?.v === VERSION && typeof record.account === "string" ? record.account : "";
  } catch {
    return "";
  }
}

export function saveWebvpnSignIn(account: string): void {
  if (!account) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, account }));
  } catch { /* storage full: asked again next time */ }
}

export function clearWebvpnSignIn(): void {
  localStorage.removeItem(KEY);
}
