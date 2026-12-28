import { computed, ref, watch } from "vue";
import {
  loginWithPassword as apiLogin,
  loginWithRememberedSignIn as apiLoginRemembered,
  submitSmsCode as apiSubmitSmsCode,
  sendSmsCode as apiSendSmsCode,
  verifyToken as apiVerifyToken,
  revokeToken,
  type LoginResponse,
  type SignInReason,
  type TokenVerificationResult,
  type UserData,
} from "../lib/api";
import { invalidateAll } from "../lib/requestCache";
import { setSignInRecheck } from "../lib/workerFetch";
import { parseBookmarkletReturn, RETURN_PARAMS, type BookmarkletReturn } from "../lib/bookmarkletReturn";
import { isSupportPath } from "../lib/supportLaunch";
import { getYanhe2Profile, verifyYanhe2, type Yanhe2Verification } from "../lib/yanhe2Api";
import type { Yanhe2Session } from "../../../shared/yanhe2Session";
import {
  YANHE2_SESSION_KEY,
  clearLapsedYanhe2Session,
  clearYanhe2Session,
  hasLapsedYanhe2Session,
  readYanhe2Session,
  saveYanhe2Session,
} from "./yanhe2Session";
import { decodeYanhe2Claims } from "../../../shared/yanhe2Session";
import { spendTicket, yanhe2Jwt, yanhektTicket, type TicketExchange } from "../lib/webvpn/sso";
import { clearWebvpnSignIn, readWebvpnSignIn, saveWebvpnSignIn } from "./webvpnSignIn";
import { clearRememberedSignIn, readRememberedSignIn, saveRememberedSignIn } from "./rememberedSignIn";
import {
  readStoredChallenge,
  readStoredDeferredFlow,
  readStoredDeferredRenewal,
  storeChallenge,
  storeDeferredFlow,
  storeDeferredRenewal,
  type StoredDeferredFlow,
} from "./signInResume";
import {
  YANHEKT_SESSION_KEY,
  clearYanhektSession,
  readYanhektAccount,
  readYanhektToken,
  saveYanhektSession,
  type YanhektSession,
} from "./yanhektSession";

// Module-singleton auth state (mirrors the desktop app's useAuth shared refs).
// The token persists in localStorage; verification goes through the Worker
// proxy against /v1/user, or comes with a password sign-in, which the Worker
// has already checked against /v1/user.

// Retired: the Worker's sealed remembered-device cookies. BIT has its trusted-
// device manager switched off, so sign-in keeps none; an old copy is deleted,
// not migrated.
try {
  localStorage.removeItem("autoslides.ssoDevice");
} catch { /* storage disabled: nothing stored either */ }

const token = ref<string | null>(readYanhektToken());
const userData = ref<UserData | null>(null);
const isVerifyingToken = ref(false);
// Sign-in link return (bookmarklet or desktop, `lib/bookmarkletReturn.ts`):
// stash only — LoginPage fills the paste fields so the user can review and hit
// Verify. Never auto-adopt.
const pendingSignIn = ref<BookmarkletReturn | null>(null);

/**
 * An SMS second factor awaiting a code.
 *
 * `resumeToken` seals the mid-login CAS flow and is a genuine session secret:
 * whoever holds it plus the texted code can finish this sign-in. It is kept
 * in memory and mirrored to this tab's sessionStorage (`signInResume.ts`)
 * until it expires (five minutes) or is spent or cancelled, so a reload
 * returns to the code already texted instead of sending another. Never
 * localStorage, never a log.
 */
export interface SmsChallengeState {
  phoneHint: string;
  resumeToken: string;
  resumeNonce: string;
  /** Epoch ms after which the Worker will refuse the code. */
  expiresAt: number;
  /** Epoch ms the school last texted (or kept) the code, for Resend Code's wait. */
  sentAt: number;
  /** What the sign-in waiting for the code is for. */
  purpose: SignInPurpose;
  /** The campus ID it signs in, for a login page opened after the code was sent. */
  account: string;
}

/**
 * What a campus sign-in is for:
 * - `full`: a sign-in, of whichever account the school says.
 * - `yanhe2`: Sign In to Yanhe 2.0, adding it to the account signed in now
 *   (typed on the login page, or renewed from Keep Me Signed In). `quiet`:
 *   a renewal the page started by itself, which keeps the working Yanhekt
 *   token so nothing on screen sees an identity change (Notes would close
 *   the note being edited); the sign-in's own new token goes unused.
 * - `renew`: the stored Yanhekt token died; the same account again, from
 *   Keep Me Signed In.
 */
export type SignInPurpose =
  | { kind: "full" }
  | { kind: "yanhe2"; quiet?: boolean }
  | { kind: "renew"; account: string };

const smsChallenge = ref<SmsChallengeState | null>(readStoredChallenge());
watch(smsChallenge, challenge => storeChallenge(challenge), { flush: "sync" });

/**
 * The stored Yanhekt token died and Keep Me Signed In could renew it only
 * with a texted code, so the renewal stopped before one was sent (see
 * `runSignIn`'s `unattended`), or the sign-in pace held the renewal back. The dead session is cleared, and with it the
 * stored copy, so the copy is held here, in memory, for the login page to
 * offer: the code is sent only when the user asks for it there. Mirrored to
 * this tab's sessionStorage so a reload still offers it; gone on any identity
 * change (a stored token at load means one happened).
 */
const deferredRenewal = ref<{ account: string; sealed: string } | null>(
  readYanhektToken() ? null : readStoredDeferredRenewal(),
);
watch(deferredRenewal, deferred => storeDeferredRenewal(deferred), { flush: "sync" });
if (!deferredRenewal.value) storeDeferredRenewal(null);

/**
 * The school's sign-in flow of a renewal stopped before its code, sealed by
 * the Worker (`sms_deferred`): Continue on the saved sign-in panel texts the
 * code in it (`/api/login/sms/send`) instead of signing in from the start.
 * Lasts as long as the Worker's seal (five minutes); spent on first use;
 * mirrored to this tab's sessionStorage; gone on any identity change.
 */
const deferredFlow = ref<StoredDeferredFlow | null>(readStoredDeferredFlow());
watch(deferredFlow, flow => storeDeferredFlow(flow), { flush: "sync" });

/**
 * Set when a renewal the page started by itself stopped at a texted code
 * (nothing sent), or was held back by the sign-in pace (HTTP 429): the app
 * takes the user to the login page's saved sign-in panel, which sends the
 * code (or waits out the pace) when they continue, and then back to where
 * they were. The login page takes it, so it leads there once. Gone on any identity
 * change.
 */
const renewalNeedsCode = ref<{ account: string } | null>(null);

/**
 * The current account's Yanhe 2.0 session, for the user menu's badge. A copy
 * of what `stores/yanhe2Session.ts` keeps in localStorage, refreshed whenever
 * the identity changes, a session is saved, or `refreshYanhe2Session` runs
 * (the menu calls it on opening, which drops one that has since expired).
 */
const yanhe2Session = ref<Yanhe2Session | null>(null);

const isLoggedIn = computed(() => token.value !== null && userData.value !== null);
const userNickname = computed(() => userData.value?.nickname ?? "");
const userId = computed(() => userData.value?.badge ?? "");

/**
 * Counts identity changes: every stored-token change, so every sign-in,
 * sign-out and account switch, and a sign-in as the same account again. The
 * check of the stored token takes the number when it starts and may only
 * commit (user data, clearing the token, telling the listeners) while it is
 * still the number: an answer about a token that has since been replaced or
 * signed out says nothing about who is signed in now. Comparing tokens would
 * not do: A, B, A is three identities.
 */
let identityGeneration = 0;
/**
 * Sign-in attempts and sign-outs, for `adoptToken`: the newest attempt owns
 * the outcome, and a sign-out while one is being verified cancels it. Kept
 * apart from `identityGeneration` so that the stored-token check finishing
 * (or dropping a dead stored token) does not cancel a sign-in in progress.
 */
let adoptAttempts = 0;
let signOuts = 0;
/**
 * `/v1/user` checks sent and not yet answered. A sign-out says itself again
 * once they are answered (see `signOut`).
 */
const userChecks = new Set<Promise<TokenVerificationResult>>();

/** `GET /v1/user` for a token, remembered in `userChecks` until it is answered. */
function verifyToken(candidate: string): Promise<TokenVerificationResult> {
  const check = apiVerifyToken(candidate);
  userChecks.add(check);
  void check.finally(() => userChecks.delete(check)).catch(() => undefined);
  return check;
}

/** How many verifications are running; `isVerifyingToken` is true while any is. */
let verifications = 0;

function beginVerification(): void {
  verifications += 1;
  isVerifyingToken.value = true;
}

function endVerification(): void {
  verifications -= 1;
  if (verifications === 0) isVerifyingToken.value = false;
}

function storeSession(session: YanhektSession | null) {
  const value = session?.token ?? null;
  const previous = token.value;
  identityGeneration += 1;
  token.value = value;
  deferredRenewal.value = null;
  deferredFlow.value = null;
  renewalNeedsCode.value = null;
  if (session === null) {
    yanhe2Session.value = null;
    // A sign-out or failed hydration in an older tab still clears that tab's
    // state, but not credentials since replaced in storage by another tab.
    if (readYanhektToken() === previous) {
      clearYanhe2Session();
      clearRememberedSignIn();
      clearYanhektSession();
    }
  } else {
    saveYanhektSession(session);
  }
  // Cached reads are keyed on a token prefix, which is a good enough cache key
  // but not a security boundary. Clearing outright on every identity change
  // (sign-in, sign-out, account switch) is trivially correct, and these are
  // rare enough that throwing the cache away costs nothing.
  if (previous !== value) invalidateAll();
}

/**
 * Listeners fired once a token has been verified and `userData` is populated.
 *
 * This hook exists to keep the dependency arrow pointing one way. Things that
 * refresh on sign-in (the subscription list, today) need to read the token, so
 * they import authStore — which means authStore must not import them back.
 * A dynamic import used to paper over that cycle, but it never actually broke
 * it: ten eager modules import subscribedCourses statically, so the bundler
 * kept it in the entry chunk anyway and only warned about the mixed style.
 *
 * Consumers register here instead, and main.ts performs the wiring at startup.
 * A listener that throws must never take down sign-in.
 */
const identityReadyListeners = new Set<() => void>();

export function onIdentityReady(listener: () => void): void {
  identityReadyListeners.add(listener);
}

// Don't let a tab with a superseded Yanhekt token use or replace another
// tab's Yanhe 2.0 session. On reload wait for /v1/user to establish the badge.
function currentSessionAccount(): string {
  return token.value && token.value === readYanhektToken() ? userId.value : "";
}

/** Re-read the stored Yanhe 2.0 session; a stale, expired or other account's one is dropped. */
function refreshYanhe2Session(): void {
  yanhe2Session.value = readYanhe2Session(currentSessionAccount());
}

function notifyIdentityReady(): void {
  // Discard a stale or different account's Yanhe 2.0 session and remembered sign-in.
  refreshYanhe2Session();
  readRememberedSignIn(currentSessionAccount());
  for (const listener of identityReadyListeners) {
    try {
      listener();
    } catch {
      /* a failed refresh must not block a successful sign-in */
    }
  }
}

/** Store a token whose /v1/user answer is in hand, as a new sign-in. */
function commitSignIn(candidate: string, user: UserData, yanhe2Session?: Yanhe2Session): void {
  lastSignInCheck = Date.now();
  storeSession({ token: candidate, account: user.badge, name: user.nickname, signedInAt: Date.now() });
  userData.value = user;
  if (yanhe2Session) saveYanhe2Session(currentSessionAccount(), yanhe2Session);
  if (__WEBVPN__ && readWebvpnSignIn() !== user.badge) clearWebvpnSignIn();
  notifyIdentityReady();
}

export type Yanhe2AdoptError = Exclude<Yanhe2Verification["status"], "verified">;

export interface AdoptResult {
  success: boolean;
  error?: string;
  /** The pasted Yanhe 2.0 session failed; nothing was signed in. */
  yanhe2Error?: Yanhe2AdoptError;
}

/**
 * Verify + adopt a token (from paste Verify, or a sign-in without a profile).
 *
 * `yanhe2` is either a session the Worker already verified (password sign-in)
 * or a pasted JWT, checked here with infosimple at the same time as the
 * Yanhekt token and matched to its badge. A pasted one that fails blocks the
 * whole sign-in: the user asked for it, so a silent half sign-in would hide
 * the problem. Leaving the field empty signs in with Yanhekt alone.
 */
async function adoptToken(
  candidate: string,
  yanhe2?: { session: Yanhe2Session } | { jwt: string },
): Promise<AdoptResult> {
  // The newest sign-in attempt owns the outcome: a later one, or a sign-out,
  // while this is being verified makes it a no-op.
  const attempt = ++adoptAttempts;
  const signOutsBefore = signOuts;
  beginVerification();
  try {
    const yanhekt = verifyToken(candidate);
    const pasted = yanhe2 && "jwt" in yanhe2
      ? verifyYanhe2(yanhe2.jwt, yanhekt.then(r => r.userData?.badge ?? ""))
      : null;
    const [result, yanhe2Result] = await Promise.all([yanhekt, pasted]);
    if (attempt !== adoptAttempts || signOutsBefore !== signOuts) {
      return { success: false, error: "Sign-in was replaced by a newer one" };
    }
    if (!result.valid || !result.userData) {
      return {
        success: false,
        error: result.networkError ? "Network error, please try again" : "Invalid token",
      };
    }
    if (yanhe2Result && yanhe2Result.status !== "verified") {
      return { success: false, yanhe2Error: yanhe2Result.status };
    }
    const session = yanhe2Result?.session ?? (yanhe2 && "session" in yanhe2 ? yanhe2.session : undefined);
    commitSignIn(candidate, result.userData, session);
    return { success: true };
  } finally {
    endVerification();
  }
}

export interface Yanhe2SignInResult {
  success: boolean;
  error?: string;
  yanhe2Error?: Yanhe2AdoptError;
}

/**
 * Add Yanhe 2.0 to the account signed in now (the login page's Sign In to
 * Yanhe 2.0 mode), from a pasted or bookmarked JWT. It must belong to that
 * account; the Yanhekt sign-in is left as it is (the bookmark's Yanhekt token
 * is not looked at).
 */
async function signInYanhe2WithJwt(jwt: string): Promise<Yanhe2SignInResult> {
  const account = currentSessionAccount();
  if (!account) return { success: false, error: "Not signed in" };
  const generation = identityGeneration;
  const result = await verifyYanhe2(jwt, Promise.resolve(account));
  if (generation !== identityGeneration) return { success: false, error: "Signed-in account changed" };
  if (result.status !== "verified") return { success: false, yanhe2Error: result.status };
  return keepYanhe2Session(account, result.session);
}

function keepYanhe2Session(account: string, session: Yanhe2Session): Yanhe2SignInResult {
  if (session.account !== account) return { success: false, yanhe2Error: "account_mismatch" };
  saveYanhe2Session(account, session);
  refreshYanhe2Session();
  return { success: true };
}

/**
 * Ask aita whether the stored Yanhe 2.0 session still holds, once per page
 * load after the Yanhekt session hydrates. A refusal forgets it (the badge
 * goes muted); no answer keeps it, like a Yanhekt network error.
 */
async function recheckYanhe2Session(): Promise<boolean> {
  const session = yanhe2Session.value;
  if (!session) return false;
  const generation = identityGeneration;
  const result = await getYanhe2Profile(session.jwt);
  if (result.kind !== "rejected" || generation !== identityGeneration) return false;
  // Only the record that was checked: another tab may have stored a new one since.
  if (readYanhe2Session(currentSessionAccount())?.jwt === session.jwt) clearYanhe2Session();
  refreshYanhe2Session();
  return true;
}

/** Read + clear a one-shot sign-in link return for the login paste fields. */
function takePendingSignIn(): BookmarkletReturn | null {
  const value = pendingSignIn.value;
  pendingSignIn.value = null;
  return value;
}

/**
 * Startup, synchronous: a sign-in link (`?token=`, or `?v=2&token=…` with the
 * Yanhe 2.0 fields) is stashed for the login form to fill in — never adopted
 * here. Its parameters are removed so no session sits in the address bar or
 * history. Not on Contact Support's page, whose link is not a sign-in.
 */
function consumeUrlToken(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("token")) return;
  // Contact Support's link carries a one-off token of its own (lib/supportLaunch.ts).
  if (isSupportPath(url.pathname)) return;
  const parsed = parseBookmarkletReturn(url.searchParams);
  for (const key of RETURN_PARAMS) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  if (parsed) pendingSignIn.value = parsed;
}

let storedSessionHydration: Promise<void> | null = null;
/** The visit's first check of the stored token has finished. */
let storedSessionChecked = false;
/** The Yanhe 2.0 renewal running (page load or tab shown), so only one runs at a time. */
let yanhe2Renewal: Promise<void> | null = null;

/**
 * Verify the stored token (`GET /v1/user`) so an existing session hydrates —
 * at most once per page load, and only when something first needs to know who
 * is signed in. main.ts calls this from a router guard for every route except
 * the `meta.skipSession` ones, so a cold visit to /apps or a legal page costs
 * no Worker request (and, through onIdentityReady, no subscription sync).
 *
 * `isVerifyingToken` flips synchronously, before the first await, so a view
 * set up right after the guard already sees the verifying state.
 */
function ensureStoredSession(): Promise<void> {
  if (!storedSessionHydration) {
    storedSessionHydration = hydrateStoredSession().finally(() => {
      storedSessionChecked = true;
    });
  }
  return storedSessionHydration;
}

async function hydrateStoredSession(): Promise<void> {
  // Also with a sign-in link waiting for review: the login page needs to know
  // whether someone is signed in to choose between a sign-in and Sign In to
  // Yanhe 2.0.
  if (__WEBVPN__ && !token.value) {
    // Not over a sign-in the user has in hand: a link to review, a code to enter.
    if (!pendingSignIn.value && !smsChallenge.value) await renewThroughWebvpn();
    return;
  }
  if (token.value) {
    const generation = identityGeneration;
    beginVerification();
    try {
      const result = await verifyToken(token.value);
      // Signed out, or signed in as someone else, while the stored token was
      // being checked: this answer is about a token that is no longer the one.
      if (generation !== identityGeneration || token.value !== readYanhektToken()) return;
      if (result.valid && result.userData) {
        lastSignInCheck = Date.now();
        // Read before notifyIdentityReady refreshes the Yanhe 2.0 session.
        const yanhe2Lapsed = hasLapsedYanhe2Session(result.userData.badge);
        // Refresh the stored account and name only after verification.
        try {
          saveYanhektSession({ account: result.userData.badge, token: token.value, name: result.userData.nickname });
        } catch { /* storage full: keep the verified session */ }
        userData.value = result.userData;
        notifyIdentityReady();
        yanhe2Renewal = keepYanhe2Current(yanhe2Lapsed).finally(() => {
          yanhe2Renewal = null;
        });
      } else if (!result.networkError) {
        // Definitively invalid: sign in again from Keep Me Signed In, or clear
        // it. On network errors keep the token so a transient outage doesn't
        // sign the user out.
        await dropDeadToken(generation);
      }
    } finally {
      endVerification();
    }
  }
}

/**
 * The stored token was refused: sign the same account in again from Keep Me
 * Signed In without texting a code, or clear the session (keeping a renewal
 * that only needs its code for the login page). `generation` is the identity
 * the refused check began with; a change since leaves everything alone.
 */
async function dropDeadToken(generation: number): Promise<void> {
  if (__WEBVPN__ && readWebvpnSignIn() === readYanhektAccount() && (await renewThroughWebvpn())) return;
  if (__WEBVPN__ && generation !== identityGeneration) return;
  const renewal = await renewDeadToken();
  if (renewal === "signed_in") return;
  if (generation !== identityGeneration || token.value !== readYanhektToken()) return;
  storeSession(null);
  userData.value = null;
  if (renewal) {
    deferredRenewal.value = { account: renewal.account, sealed: renewal.sealed };
    if (renewal.flow) deferredFlow.value = renewal.flow;
    renewalNeedsCode.value = { account: renewal.account };
  }
}

// ---- Re-checking the sign-in while the page is open --------------------------
// A token can die while a tab sits open (it expires, or the account signs out
// elsewhere), and the visit's one check would never notice. So a signed-in tab
// asks again every hour while it is visible, when it is shown again after more
// than an hour, and whenever our Worker refuses a request with 401
// (lib/workerFetch.ts). Each check is one `/api/yanhekt/v1/user`.

const RECHECK_INTERVAL_MS = 60 * 60 * 1000;
/** How often the visible tab looks at the clock; the look itself sends nothing. */
const RECHECK_TICK_MS = 60 * 1000;
/** When the stored token was last confirmed (a verified check or a sign-in), ms. */
let lastSignInCheck = 0;
let signInRecheck: Promise<boolean> | null = null;

/**
 * Check the stored token again, one run at a time. True when the same token
 * still holds; false when there is none, it changed meanwhile, Yanhekt could
 * not be reached, or it was refused (which starts the signed-out handling).
 * Before the visit's first check has finished, that check is the answer.
 */
function recheckSignIn(): Promise<boolean> {
  if (!signInRecheck) {
    signInRecheck = runSignInRecheck().finally(() => {
      signInRecheck = null;
    });
  }
  return signInRecheck;
}

async function runSignInRecheck(): Promise<boolean> {
  const checked = token.value;
  if (!checked) return false;
  if (!storedSessionChecked) {
    await ensureStoredSession();
    return token.value === checked && userData.value !== null;
  }
  // Not `isVerifyingToken`: the page carries on as signed in while it asks.
  const generation = identityGeneration;
  const result = await verifyToken(checked);
  if (generation !== identityGeneration || token.value !== checked) return false;
  if (result.valid) {
    lastSignInCheck = Date.now();
    return true;
  }
  if (!result.networkError) await dropDeadToken(generation);
  return false;
}

/** The visible, signed-in tab's check is due. */
function recheckIfDue(): void {
  if (document.visibilityState !== "visible") return;
  if (!token.value || userData.value === null || !storedSessionChecked) return;
  if (Date.now() - lastSignInCheck < RECHECK_INTERVAL_MS) return;
  void recheckSignIn();
}

setSignInRecheck(recheckSignIn);
if (typeof window !== "undefined" && typeof document !== "undefined") {
  window.setInterval(recheckIfDue, RECHECK_TICK_MS);
  document.addEventListener("visibilitychange", recheckIfDue);
}

export interface SignInAttempt {
  success: boolean;
  error?: string;
  /** Sign In to Yanhe 2.0 only: the campus sign-in did not add Yanhe 2.0. */
  yanhe2Error?: Yanhe2AdoptError;
  /**
   * A full campus sign-in that succeeded without Yanhe 2.0, though the Worker
   * tried it. The login page says so instead of leaving silently.
   */
  yanhe2Missed?: "account_mismatch" | "unavailable";
  reason?: SignInReason;
  /** True when an SMS code is now required; see `smsChallenge`. */
  smsRequired?: boolean;
  /** `sms_deferred` with the Worker's sealed flow: no code was texted yet. */
  deferred?: { resumeToken: string; resumeNonce: string; expiresAt: number };
}

/**
 * Finish a completed password or SMS sign-in. The Worker's own /v1/user read
 * is as good as ours, so the token is verified again only when it is missing.
 * Call only while `attempt` is still the newest sign-in.
 */
async function finishSignIn(
  result: Extract<LoginResponse, { status: "signed_in" }>,
  attempt: number,
  purpose: SignInPurpose,
): Promise<SignInAttempt> {
  if (purpose.kind === "yanhe2") return finishYanhe2SignIn(result, attempt, purpose.quiet === true);
  if (purpose.kind === "renew") {
    const outcome = await finishSameAccountSignIn(result, attempt, purpose.account);
    return outcome.committed ? { success: true } : { success: false, error: outcome.error };
  }
  const { token: candidate, user } = result.yanhekt;
  const yanhe2Session = result.yanhe2.status === "signed_in" ? result.yanhe2.session : undefined;
  let outcome: SignInAttempt;
  if (!user?.badge) {
    outcome = await adoptToken(candidate, yanhe2Session && { session: yanhe2Session });
  } else if (attempt !== adoptAttempts) {
    return { success: false, error: "Sign-in was replaced by a newer one" };
  } else {
    commitSignIn(candidate, user, yanhe2Session);
    outcome = { success: true };
  }
  if (!outcome.success) return outcome;
  keepRememberedSignIn(result.rememberedSignIn);
  const missed = result.yanhe2.status;
  if (missed === "signed_in" || missed === "skipped") return outcome;
  return { ...outcome, yanhe2Missed: missed === "account_mismatch" ? "account_mismatch" : "unavailable" };
}

/** A sign-in without "Keep me signed in" also forgets an earlier one. */
function keepRememberedSignIn(sealed: string | undefined): void {
  if (sealed) saveRememberedSignIn(currentSessionAccount(), sealed);
  else clearRememberedSignIn();
}

/**
 * A campus sign-in of a known account: Sign In to Yanhe 2.0, or a renewal
 * from Keep Me Signed In. Anyone else is refused. Its fresh Yanhekt token
 * replaces the current one even when Yanhe 2.0 did not come along, so no
 * token goes unused, and Keep Me Signed In is handled as in any sign-in.
 */
async function finishSameAccountSignIn(
  result: Extract<LoginResponse, { status: "signed_in" }>,
  attempt: number,
  account: string,
  keepToken = false,
): Promise<{ committed: boolean; yanhe2?: Yanhe2Session; error?: string }> {
  const generation = identityGeneration;
  const { token: candidate } = result.yanhekt;
  const user = result.yanhekt.user?.badge ? result.yanhekt.user : (await verifyToken(candidate)).userData;
  if (attempt !== adoptAttempts || generation !== identityGeneration) {
    return { committed: false, error: "Sign-in was replaced by a newer one" };
  }
  if (!account || !user || user.badge !== account) return { committed: false, error: "account_mismatch" };
  const yanhe2 = result.yanhe2.status === "signed_in" && result.yanhe2.session.account === account
    ? result.yanhe2.session
    : undefined;
  if (keepToken && currentSessionAccount() === account) {
    if (yanhe2) saveYanhe2Session(account, yanhe2);
    refreshYanhe2Session();
  } else {
    commitSignIn(candidate, user, yanhe2);
  }
  keepRememberedSignIn(result.rememberedSignIn);
  return { committed: true, yanhe2 };
}

/** Sign In to Yanhe 2.0: only a sign-in that brought it counts as success. */
async function finishYanhe2SignIn(
  result: Extract<LoginResponse, { status: "signed_in" }>,
  attempt: number,
  quiet: boolean,
): Promise<SignInAttempt> {
  const outcome = await finishSameAccountSignIn(result, attempt, currentSessionAccount(), quiet);
  if (!outcome.committed) {
    return outcome.error === "account_mismatch"
      ? { success: false, yanhe2Error: "account_mismatch" }
      : { success: false, error: outcome.error };
  }
  if (outcome.yanhe2) return { success: true };
  return { success: false, yanhe2Error: result.yanhe2.status === "account_mismatch" ? "account_mismatch" : "unavailable" };
}

async function loginWithPassword(
  username: string,
  password: string,
  keepSignedIn = false,
  purpose: "full" | "yanhe2" = "full",
): Promise<SignInAttempt> {
  const account = purpose === "yanhe2" ? currentSessionAccount() : username;
  return runSignIn(() => paced("login", () => apiLogin(username, password, keepSignedIn)), { kind: purpose }, account);
}

/**
 * Answers that make a Keep Me Signed In copy useless: the Worker cannot open
 * it, or the school refuses the password inside it (changed since, or the
 * account is locked). Retrying such a copy on every page load could only
 * lock the account, so it is forgotten and the user types the password.
 */
const DEAD_COPY_REASONS: ReadonlySet<SignInReason> = new Set<SignInReason>([
  "remembered_sign_in_expired",
  "bad_credentials",
  "account_locked",
  "account_inactive",
  "account_dormant",
]);

/**
 * Sign in again from a Keep Me Signed In copy, through the same /api/login.
 * Asked by the user (the login page), it may end in an SMS challenge like a
 * typed sign-in. `unattended` (a renewal the page starts by itself) never
 * texts a code: a second factor ends it with reason `sms_deferred`.
 */
async function signInFromRemembered(
  sealed: string,
  purpose: Exclude<SignInPurpose, { kind: "full" }>,
  account: string,
  unattended = false,
): Promise<SignInAttempt> {
  const outcome = await runSignIn(
    () => paced("login", () => apiLoginRemembered(sealed, !unattended)),
    purpose,
    account,
    unattended,
  );
  if (outcome.reason && DEAD_COPY_REASONS.has(outcome.reason)) {
    if (readRememberedSignIn(account) === sealed) clearRememberedSignIn();
    if (deferredRenewal.value?.sealed === sealed) deferredRenewal.value = null;
  }
  return outcome;
}

/**
 * Page load, the stored Yanhekt token refused: sign the same account in again
 * from its Keep Me Signed In copy, if there is one, without texting a code.
 * `signed_in` once signed in; the copy when only a texted code, or the
 * sign-in pace (HTTP 429), stands in the way (the caller keeps it in
 * `deferredRenewal` for the login page, whose saved sign-in panel waits out
 * the pace); else null.
 */
async function renewDeadToken(): Promise<
  "signed_in" | { account: string; sealed: string; flow?: StoredDeferredFlow } | null
> {
  const account = readYanhektAccount();
  const sealed = readRememberedSignIn(account);
  if (!sealed) return null;
  const outcome = await signInFromRemembered(sealed, { kind: "renew", account }, account, true);
  if (outcome.success) {
    clearLapsedYanhe2Session(account);
    return "signed_in";
  }
  if (outcome.reason === "rate_limited") return { account, sealed };
  if (outcome.reason !== "sms_deferred") return null;
  return { account, sealed, flow: outcome.deferred && { account, kind: "renew", ...outcome.deferred } };
}

/**
 * Signed in (page load, or the tab shown again): when the Yanhe 2.0 session
 * has run out or aita refuses it, add it again from Keep Me Signed In, as
 * Sign In to Yanhe 2.0 would, but never texting a code: the user may be
 * anywhere by the time the school asks for one, or gone. When it does ask,
 * `renewalNeedsCode` takes the user to the saved sign-in panel, which sends
 * the code when they continue.
 * Only a session that was there is renewed. Whatever happens, the run-out
 * record is forgotten, so one that cannot be renewed is not retried; only a
 * renewal the sign-in pace held back (`rate_limited`) keeps it.
 */
async function keepYanhe2Current(lapsed: boolean): Promise<void> {
  const refused = !lapsed && (await recheckYanhe2Session());
  if (__WEBVPN__ && (lapsed || refused || !yanhe2Session.value) && readWebvpnSignIn() === currentSessionAccount()) {
    // Tried on every page load without one: WebVPN's next sign-in may bring it.
    const before = identityGeneration;
    const jwt = await yanhe2Jwt();
    if (before !== identityGeneration) return;
    if (jwt && (await signInYanhe2WithJwt(jwt)).success) return;
  }
  if (!lapsed && !refused) return;
  const account = currentSessionAccount();
  const sealed = readRememberedSignIn(account);
  const generation = identityGeneration;
  if (sealed) {
    const outcome = await signInFromRemembered(sealed, { kind: "yanhe2", quiet: true }, account, true);
    if (outcome.reason === "sms_deferred" && generation === identityGeneration && currentSessionAccount() === account) {
      if (outcome.deferred) deferredFlow.value = { account, kind: "yanhe2", ...outcome.deferred };
      renewalNeedsCode.value = { account };
    }
    // Paced, so not tried: keep the run-out record for the next page load or show.
    if (outcome.reason === "rate_limited") return;
  }
  clearLapsedYanhe2Session(account);
}

export interface WebvpnSignInResult {
  success: boolean;
  /** Signed in to Yanhekt only, as `SignInAttempt.yanhe2Missed`. */
  yanhe2Missed?: SignInAttempt["yanhe2Missed"];
  /** `no_session`: the campus session inside WebVPN has ended. `rate_limited`: see `signInPausedUntil`. */
  reason?: "no_session" | "rate_limited" | "unavailable";
}

/**
 * WebVPN edition: sign in from the campus session WebVPN's own sign-in left
 * (`lib/webvpn/sso.ts`), without a password or a texted code.
 *
 * `expected` is set when the page does this by itself: then only that account
 * may be signed in, so another person's WebVPN sign-in in this browser is left
 * alone. The Yanhe 2.0 session says whose it is, so without one nothing is done.
 */
async function signInThroughWebvpn(expected = ""): Promise<WebvpnSignInResult> {
  if (!__WEBVPN__) return { success: false, reason: "unavailable" }; // leaves the rest out of the other builds
  if (signInPausedUntil.value.login > Date.now()) return { success: false, reason: "rate_limited" };
  const attempt = ++adoptAttempts;
  const signOutsBefore = signOuts;
  const generation = identityGeneration;
  const replaced = () => attempt !== adoptAttempts || signOutsBefore !== signOuts || generation !== identityGeneration;
  const failed: WebvpnSignInResult = { success: false, reason: "unavailable" };
  beginVerification();
  try {
    const jwt = await yanhe2Jwt();
    if (replaced()) return failed;
    if (expected && (!jwt || decodeYanhe2Claims(jwt)?.account !== expected)) return failed;
    let spent: TicketExchange = { kind: "no_answer" };
    // A ticket is good for one use, so a second try needs a new one.
    for (let tries = 0; tries < 2 && spent.kind === "no_answer"; tries++) {
      const ticket = await yanhektTicket();
      if (!ticket) return { success: false, reason: "no_session" };
      if (replaced()) return failed;
      spent = await spendTicket(ticket);
    }
    if (spent.kind === "rate_limited") {
      const seconds = Math.min(Math.max(Number(spent.retryAfter) || 60, 1), 600);
      signInPausedUntil.value = { ...signInPausedUntil.value, login: Date.now() + seconds * 1000 };
      return { success: false, reason: "rate_limited" };
    }
    if (spent.kind !== "token" || replaced()) return failed;
    const both = await adoptToken(spent.token, jwt ? { jwt } : undefined);
    if (both.success) return jwt ? { success: true } : { success: true, yanhe2Missed: "unavailable" };
    if (!both.yanhe2Error || expected) return failed;
    // Yanhe 2.0 alone failed: sign in to Yanhekt, as a password sign-in does.
    const yanhekt = await adoptToken(spent.token);
    if (!yanhekt.success) return failed;
    return { success: true, yanhe2Missed: both.yanhe2Error === "account_mismatch" ? "account_mismatch" : "unavailable" };
  } catch {
    return failed;
  } finally {
    endVerification();
  }
}

/** The login page's button; `keep` is its Keep Me Signed In box. */
async function loginThroughWebvpn(keep: boolean): Promise<WebvpnSignInResult> {
  const result = await signInThroughWebvpn();
  if (!result.success) return result;
  if (keep) saveWebvpnSignIn(currentSessionAccount());
  else clearWebvpnSignIn();
  return result;
}

/**
 * Add Yanhe 2.0 to the account signed in now, from WebVPN's sign-in. The
 * Yanhekt sign-in stays as it is: WebVPN's may be another person's.
 */
async function addYanhe2ThroughWebvpn(keep: boolean): Promise<Yanhe2SignInResult> {
  if (!__WEBVPN__) return { success: false };
  const generation = identityGeneration;
  beginVerification();
  try {
    const jwt = await yanhe2Jwt();
    if (!jwt || generation !== identityGeneration) return { success: false };
    const result = await signInYanhe2WithJwt(jwt);
    if (result.success) {
      if (keep) saveWebvpnSignIn(currentSessionAccount());
      else clearWebvpnSignIn();
    }
    return result;
  } finally {
    endVerification();
  }
}

/** Sign in again by itself, when Keep Me Signed In was ticked for WebVPN's sign-in. */
async function renewThroughWebvpn(): Promise<boolean> {
  const account = readWebvpnSignIn();
  return account !== "" && (await signInThroughWebvpn(account)).success;
}

/** For the login page: whether a stopped renewal sent the user here; clears it. */
function takeRenewalNeedsCode(): boolean {
  const pending = renewalNeedsCode.value !== null;
  renewalNeedsCode.value = null;
  return pending;
}

/**
 * A tab left open past the Yanhe 2.0 session's 24 hours and shown again:
 * renew it like a page load would. Only the run-out record starts one, and
 * the attempt forgets it, so each session is renewed at most once.
 */
function renewLapsedYanhe2OnShow(): void {
  if (document.visibilityState !== "visible" || yanhe2Renewal) return;
  const account = currentSessionAccount();
  if (!account || !hasLapsedYanhe2Session(account)) return;
  yanhe2Renewal = keepYanhe2Current(true).finally(() => {
    yanhe2Renewal = null;
  });
}

/**
 * Another tab signed in to Yanhe 2.0, renewed it, or dropped it: follow, so
 * this tab neither shows a stale badge nor renews a session already renewed.
 */
function followYanhe2Storage(event: StorageEvent): void {
  if (event.key === YANHE2_SESSION_KEY || event.key === null) refreshYanhe2Session();
}

/**
 * Another tab signed in, signed in again, or signed out: follow the stored
 * sign-in, so this tab neither keeps sending a token that has been replaced
 * (and re-checks it back into use while the other tab uses the new one) nor
 * stays signed in after a sign-out. A token another tab stores has already
 * passed /v1/user there; the same account's carries on without a request,
 * another account's is checked like a stored token on page load.
 */
function followStoredSignIn(): void {
  const stored = readYanhektToken();
  if (stored === token.value) return;
  if (stored === null) {
    // Storage is already clear, so this only drops this tab's state.
    storeSession(null);
    userData.value = null;
    return;
  }
  const sameAccount = userData.value !== null && readYanhektAccount() === userData.value.badge;
  identityGeneration += 1;
  token.value = stored;
  deferredRenewal.value = null;
  deferredFlow.value = null;
  renewalNeedsCode.value = null;
  invalidateAll();
  if (sameAccount) {
    lastSignInCheck = Date.now();
    notifyIdentityReady();
    return;
  }
  userData.value = null;
  storedSessionHydration = hydrateStoredSession().finally(() => {
    storedSessionChecked = true;
  });
}

function followYanhektStorage(event: StorageEvent): void {
  if (event.key === YANHEKT_SESSION_KEY || event.key === null) followStoredSignIn();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  document.addEventListener("visibilitychange", renewLapsedYanhe2OnShow);
  window.addEventListener("storage", followYanhe2Storage);
  window.addEventListener("storage", followYanhektStorage);
}

/**
 * The Keep Me Signed In copy the login page can offer, and what for: adding
 * Yanhe 2.0 to the account signed in now, or the dead session renewal held
 * back for its code. Null when there is none.
 */
function savedSignIn(): { account: string; sealed: string; purpose: Exclude<SignInPurpose, { kind: "full" }> } | null {
  const account = currentSessionAccount();
  if (account) {
    const sealed = readRememberedSignIn(account);
    return sealed ? { account, sealed, purpose: { kind: "yanhe2" } } : null;
  }
  if (token.value) return null; // a stored session still being checked
  const deferred = deferredRenewal.value;
  return deferred ? { ...deferred, purpose: { kind: "renew", account: deferred.account } } : null;
}

/** The account the login page can sign in with a saved sign-in, or "". */
function savedSignInAccount(): string {
  return savedSignIn()?.account ?? "";
}

/**
 * The login page's Continue with Saved Sign-In: the user is there and asked,
 * so this sign-in may text a code (and usually does, the page-load renewal
 * having stopped at one), ending in `smsRequired` like a typed password.
 */
async function continueSavedSignIn(): Promise<SignInAttempt> {
  const saved = savedSignIn();
  if (!saved) return { success: false, error: "No saved sign-in" };
  // The stopped renewal's own flow, if the school still holds it open: only
  // the code is left to text. Spent either way; a closed flow (or a seal that
  // has run out) falls back to signing in from the start.
  const flow = deferredFlow.value;
  deferredFlow.value = null;
  if (flow && flow.account === saved.account && flow.kind === saved.purpose.kind && flow.expiresAt > Date.now()) {
    const sent = await runSignIn(
      () => paced("send", () => apiSendSmsCode(flow.resumeToken, flow.resumeNonce)),
      saved.purpose,
      saved.account,
    );
    // Paced: nothing was sent, so the flow stays for the next Continue.
    if (sent.reason === "rate_limited") deferredFlow.value = flow;
    if (sent.reason !== "challenge_expired") return sent;
  }
  return signInFromRemembered(saved.sealed, saved.purpose, saved.account);
}

/** Sign-in requests on the wire: /api/login and /api/login/sms rounds. */
let signInsInFlight = 0;

/**
 * Sign-in routes the Worker paces apart: signing in (`/api/login`, the code
 * check `/api/login/sms`) and texting a code (`/api/login/sms/send`).
 */
export type SignInPace = "login" | "send";

/**
 * When each kind of sign-in request may go out again (ms since epoch; 0 =
 * now), after a 429. Memory only: a reload forgets it and the Worker refuses
 * again if it must. The login page counts down from it.
 */
const signInPausedUntil = ref<Record<SignInPace, number>>({ login: 0, send: 0 });

/**
 * Send one sign-in request unless its kind is paused; a paused kind answers
 * `rate_limited` at once without a request, and a 429 starts the pause.
 */
async function paced(kind: SignInPace, request: () => Promise<LoginResponse>): Promise<LoginResponse> {
  const waitMs = signInPausedUntil.value[kind] - Date.now();
  if (waitMs > 0) {
    return {
      status: "failed",
      reason: "rate_limited",
      error: "Too many sign-in attempts",
      retryAfterSeconds: Math.ceil(waitMs / 1000),
    };
  }
  const result = await request();
  if (result.status === "failed" && result.reason === "rate_limited") {
    const until = Date.now() + (result.retryAfterSeconds ?? 60) * 1000;
    signInPausedUntil.value = { ...signInPausedUntil.value, [kind]: until };
  }
  return result;
}

/**
 * One /api/login round, typed or remembered. The newest attempt owns the
 * outcome. An `unattended` one (a renewal the page starts by itself) yields
 * to the user: it does not start while a sign-in is on the wire or a code is
 * awaited, leaves that code prompt alone, and is outranked by any sign-in
 * started after it.
 */
async function runSignIn(
  request: () => Promise<LoginResponse>,
  purpose: SignInPurpose,
  account: string,
  unattended = false,
): Promise<SignInAttempt> {
  if (unattended && (signInsInFlight > 0 || smsChallenge.value)) {
    return { success: false, error: "A sign-in is already in progress" };
  }
  const attempt = ++adoptAttempts;
  const generation = signOuts;
  if (!unattended) smsChallenge.value = null;
  signInsInFlight += 1;
  let result: LoginResponse;
  try {
    result = await request();
  } finally {
    signInsInFlight -= 1;
  }
  if (attempt !== adoptAttempts || generation !== signOuts) {
    return { success: false, error: "Sign-in was replaced by a newer one" };
  }

  // Password accepted, but campus SSO wants a texted code first.
  if (result.status === "sms_required") {
    smsChallenge.value = {
      phoneHint: result.sms.phoneHint,
      resumeToken: result.sms.resumeToken,
      resumeNonce: result.sms.resumeNonce,
      expiresAt: Date.now() + result.sms.expiresIn * 1000,
      sentAt: Date.now(),
      purpose,
      account,
    };
    return { success: false, smsRequired: true };
  }

  // `sendSms: false` and the school wants a code: none was texted.
  if (result.status === "sms_deferred") {
    const { resumeToken, resumeNonce, expiresIn } = result.deferred;
    return {
      success: false,
      reason: "sms_deferred",
      deferred: { resumeToken, resumeNonce, expiresAt: Date.now() + expiresIn * 1000 },
    };
  }

  if (result.status !== "signed_in") {
    return { success: false, error: result.error || "Login failed", reason: result.reason };
  }
  return finishSignIn(result, attempt, purpose);
}

/** Answer the pending second factor. Keeps the challenge on a retryable failure. */
async function submitSmsCode(code: string): Promise<SignInAttempt> {
  const challenge = smsChallenge.value;
  if (!challenge) {
    return { success: false, reason: "challenge_expired", error: "Please sign in again" };
  }
  if (Date.now() >= challenge.expiresAt) {
    smsChallenge.value = null;
    return { success: false, reason: "challenge_expired", error: "Please sign in again" };
  }

  const attempt = ++adoptAttempts;
  signInsInFlight += 1;
  let result: LoginResponse;
  try {
    result = await paced("login", () => apiSubmitSmsCode(challenge.resumeToken, challenge.resumeNonce, code));
  } finally {
    signInsInFlight -= 1;
  }
  if (attempt !== adoptAttempts || challenge !== smsChallenge.value) {
    return { success: false, error: "Sign-in was replaced by a newer one" };
  }

  if (result.status === "signed_in") {
    // Drop the resume token the moment it is spent.
    smsChallenge.value = null;
    return finishSignIn(result, attempt, challenge.purpose);
  }

  if (result.status === "sms_required" || result.status === "sms_deferred") {
    return { success: false, reason: "unknown", error: "Verification failed" };
  }
  // The flow behind an expired/spent resume token is gone, so give up the prompt.
  if (result.reason === "challenge_expired") smsChallenge.value = null;

  return { success: false, error: result.error || "Verification failed", reason: result.reason };
}

export interface ResendResult {
  success: boolean;
  /** The school sent nothing new: the code it texted earlier is still valid. */
  stillValid?: boolean;
  reason?: SignInReason;
  error?: string;
}

/**
 * Resend Code: ask the school to text the pending code again, in the same
 * sign-in. The code step stays whatever happens, except when its sign-in is
 * gone (`challenge_expired`), which ends it like a refused code would.
 */
async function resendSmsCode(): Promise<ResendResult> {
  const challenge = smsChallenge.value;
  if (!challenge || Date.now() >= challenge.expiresAt) {
    smsChallenge.value = null;
    return { success: false, reason: "challenge_expired", error: "Please sign in again" };
  }
  signInsInFlight += 1;
  let result: LoginResponse;
  try {
    result = await paced("send", () => apiSendSmsCode(challenge.resumeToken, challenge.resumeNonce));
  } finally {
    signInsInFlight -= 1;
  }
  // Answered, cancelled or replaced meanwhile: this resend says nothing about it.
  if (challenge !== smsChallenge.value) return { success: false, error: "Sign-in was replaced by a newer one" };
  if (result.status === "sms_required") {
    smsChallenge.value = {
      ...challenge,
      phoneHint: result.sms.phoneHint || challenge.phoneHint,
      resumeToken: result.sms.resumeToken,
      resumeNonce: result.sms.resumeNonce,
      expiresAt: Date.now() + result.sms.expiresIn * 1000,
      sentAt: result.sms.stillValid ? challenge.sentAt : Date.now(),
    };
    return { success: true, stillValid: result.sms.stillValid === true };
  }
  if (result.status !== "failed") return { success: false, reason: "unknown", error: "Resend failed" };
  if (result.reason === "challenge_expired") smsChallenge.value = null;
  return { success: false, reason: result.reason, error: result.error };
}

/** Abandon a pending second factor, discarding the resume token. */
function cancelSmsChallenge() {
  smsChallenge.value = null;
}

function signOut() {
  const current = token.value;
  // Counts even with no token to drop: it cancels a sign-in still being verified.
  signOuts += 1;
  if (__WEBVPN__) clearWebvpnSignIn();
  storeSession(null);
  userData.value = null;
  smsChallenge.value = null;
  // The remembered-device blob deliberately survives sign-out: it is what
  // spares the user another SMS next time. Clearing site data drops it.
  // Fire-and-forget server revoke so the UI never waits on the network.
  if (!current) return;
  void revokeToken(current);
  // A /v1/user check sent before the sign-out can be answered after it, and
  // the server would then act on a sign-in the user has left. So once every
  // such check is answered, the sign-out goes out again, unless the user has
  // signed in since. It is not held back until then: a reload right after
  // (Clear All Data) would lose it.
  const before = [...userChecks];
  if (before.length === 0) return;
  const attempts = adoptAttempts;
  void Promise.allSettled(before).then(() => {
    if (token.value === null && attempts === adoptAttempts) void revokeToken(current);
  });
}

export const authStore = {
  token,
  userData,
  isLoggedIn,
  isVerifyingToken,
  pendingSignIn,
  smsChallenge,
  signInPausedUntil,
  userNickname,
  userId,
  yanhe2Session,
  refreshYanhe2Session,
  getYanhe2Session: () => readYanhe2Session(currentSessionAccount()),
  saveYanhe2Session: (session: Yanhe2Session) => {
    const saved = saveYanhe2Session(currentSessionAccount(), session);
    refreshYanhe2Session();
    return saved;
  },
  consumeUrlToken,
  ensureStoredSession,
  followStoredSignIn,
  takePendingSignIn,
  adoptToken,
  signInYanhe2WithJwt,
  loginWithPassword,
  loginThroughWebvpn,
  addYanhe2ThroughWebvpn,
  submitSmsCode,
  resendSmsCode,
  cancelSmsChallenge,
  savedSignInAccount,
  continueSavedSignIn,
  renewalNeedsCode,
  takeRenewalNeedsCode,
  signOut,
};
