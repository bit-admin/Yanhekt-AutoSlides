export const YANHEKT_SESSION_KEY = "autoslides.yanhektSession";
const LEGACY_TOKEN_KEY = "autoslides.token";

export interface YanhektSession {
  account: string;
  token: string;
}

/** Read only the credential. /v1/user, not the account hint on disk, establishes identity. */
export function readYanhektToken(): string | null {
  const raw = localStorage.getItem(YANHEKT_SESSION_KEY);
  let token: unknown;
  if (raw === null) {
    token = localStorage.getItem(LEGACY_TOKEN_KEY);
    if (token === null) return null;
  } else {
    try {
      token = JSON.parse(raw)?.token;
    } catch { /* malformed record; don't fall back to a superseded credential */ }
  }
  if (typeof token === "string" && /^[a-f\d]{32}$/i.test(token)) return token;
  clearYanhektSession();
  return null;
}

export function saveYanhektSession({ account, token }: YanhektSession): void {
  const raw = JSON.stringify({ account, token });
  if (localStorage.getItem(YANHEKT_SESSION_KEY) !== raw) localStorage.setItem(YANHEKT_SESSION_KEY, raw);
  // Write first so a quota failure during migration doesn't lose a working token.
  localStorage.removeItem(LEGACY_TOKEN_KEY);
}

export function clearYanhektSession(): void {
  localStorage.removeItem(YANHEKT_SESSION_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
}
