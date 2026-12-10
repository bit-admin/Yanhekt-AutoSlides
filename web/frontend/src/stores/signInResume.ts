// A sign-in waiting on the user, kept in this tab's sessionStorage so a reload
// picks it up instead of starting over (and texting another code):
// - the SMS step: the Worker's sealed resume state, until it expires;
// - a dead session's renewal held back for its code: the Keep Me Signed In
//   copy it would use, which the dead session's sign-out took off localStorage;
// - a renewal stopped before its code: the Worker's sealed school flow, so
//   Continue only has to text the code, until it expires.
// sessionStorage, never localStorage: it belongs to this tab and goes with it.

/** Bump when a record changes shape. */
const VERSION = 1;
const CHALLENGE_KEY = "autoslides.smsChallenge";
const DEFERRED_KEY = "autoslides.deferredRenewal";
const FLOW_KEY = "autoslides.deferredFlow";

export interface StoredChallenge {
  phoneHint: string;
  resumeToken: string;
  resumeNonce: string;
  expiresAt: number;
  sentAt: number;
  purpose: { kind: "full" } | { kind: "yanhe2"; quiet?: boolean } | { kind: "renew"; account: string };
  account: string;
}

export interface StoredDeferredRenewal {
  account: string;
  sealed: string;
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null; // storage disabled: memory only, as before
  }
}

function read(key: string): Record<string, unknown> | null {
  const store = storage();
  const raw = store?.getItem(key);
  if (!store || raw == null) return null;
  try {
    const record: unknown = JSON.parse(raw);
    if (record && typeof record === "object" && (record as { v?: unknown }).v === VERSION) {
      return record as Record<string, unknown>;
    }
    if (record && typeof record === "object" && typeof (record as { v?: unknown }).v === "number") {
      return null; // another build's record: leave it
    }
  } catch { /* corrupt: drop it */ }
  store.removeItem(key);
  return null;
}

function write(key: string, value: object | null): void {
  const store = storage();
  if (!store) return;
  try {
    if (value) store.setItem(key, JSON.stringify({ v: VERSION, ...value }));
    else store.removeItem(key);
  } catch { /* quota: memory still holds it */ }
}

const isPurpose = (value: unknown): value is StoredChallenge["purpose"] => {
  const purpose = value as { kind?: unknown; account?: unknown } | null;
  if (!purpose || typeof purpose !== "object") return false;
  if (purpose.kind === "full" || purpose.kind === "yanhe2") return true;
  return purpose.kind === "renew" && typeof purpose.account === "string" && purpose.account !== "";
};

/** The SMS step this tab was on, unless it has expired (then it is dropped). */
export function readStoredChallenge(now = Date.now()): StoredChallenge | null {
  const record = read(CHALLENGE_KEY);
  if (!record) return null;
  const { phoneHint, resumeToken, resumeNonce, expiresAt, purpose, account } = record;
  // Five minutes before expiry when not recorded: when the code was texted.
  const sentAt = typeof record.sentAt === "number" ? record.sentAt : (typeof expiresAt === "number" ? expiresAt - 300_000 : 0);
  if (
    typeof phoneHint === "string" && typeof resumeToken === "string" && resumeToken
    && typeof resumeNonce === "string" && resumeNonce && typeof expiresAt === "number" && expiresAt > now
    && isPurpose(purpose) && typeof account === "string"
  ) {
    return { phoneHint, resumeToken, resumeNonce, expiresAt, sentAt, purpose, account };
  }
  write(CHALLENGE_KEY, null);
  return null;
}

export function storeChallenge(challenge: StoredChallenge | null): void {
  write(CHALLENGE_KEY, challenge && {
    phoneHint: challenge.phoneHint,
    resumeToken: challenge.resumeToken,
    resumeNonce: challenge.resumeNonce,
    expiresAt: challenge.expiresAt,
    sentAt: challenge.sentAt,
    purpose: challenge.purpose.kind === "renew"
      ? { kind: "renew", account: challenge.purpose.account }
      : challenge.purpose.kind === "yanhe2" ? { kind: "yanhe2" } : { kind: "full" },
    account: challenge.account,
  });
}

export function readStoredDeferredRenewal(): StoredDeferredRenewal | null {
  const record = read(DEFERRED_KEY);
  if (!record) return null;
  const { account, sealed } = record;
  if (typeof account === "string" && account && typeof sealed === "string" && sealed) return { account, sealed };
  write(DEFERRED_KEY, null);
  return null;
}

export function storeDeferredRenewal(deferred: StoredDeferredRenewal | null): void {
  write(DEFERRED_KEY, deferred && { account: deferred.account, sealed: deferred.sealed });
}

export interface StoredDeferredFlow {
  account: string;
  /** What the stopped renewal was for. */
  kind: "renew" | "yanhe2";
  resumeToken: string;
  resumeNonce: string;
  expiresAt: number;
}

/** The sealed school flow of a renewal stopped before its code, unless expired. */
export function readStoredDeferredFlow(now = Date.now()): StoredDeferredFlow | null {
  const record = read(FLOW_KEY);
  if (!record) return null;
  const { account, kind, resumeToken, resumeNonce, expiresAt } = record;
  if (
    typeof account === "string" && account && (kind === "renew" || kind === "yanhe2")
    && typeof resumeToken === "string" && resumeToken && typeof resumeNonce === "string" && resumeNonce
    && typeof expiresAt === "number" && expiresAt > now
  ) {
    return { account, kind, resumeToken, resumeNonce, expiresAt };
  }
  write(FLOW_KEY, null);
  return null;
}

export function storeDeferredFlow(flow: StoredDeferredFlow | null): void {
  write(FLOW_KEY, flow && {
    account: flow.account,
    kind: flow.kind,
    resumeToken: flow.resumeToken,
    resumeNonce: flow.resumeNonce,
    expiresAt: flow.expiresAt,
  });
}
