/**
 * `fetch` for this site's own Worker (`/api/*`), recovering from a sign-in
 * that died while the page was open.
 *
 * The page checks the stored token once per visit and then trusts it, but a
 * token can stop working while a tab sits open: it expires, or the account
 * signs out elsewhere. When the Worker refuses a request for its sign-in
 * (HTTP 401 with `error: "sign-in-required"`), the request re-checks
 * the sign-in once (`/api/yanhekt/v1/user`, shared by every caller that hits
 * a 401 at the same moment) and, if the token still holds, retries itself
 * once. A second refusal, or a re-check that finds the token dead, is returned
 * as it is: the re-check has already started the usual signed-out handling.
 * Any other 401 (one relayed from Yanhe 2.0 for an expired session) goes
 * straight to the caller, which knows what it means.
 *
 * The re-check lives in the auth store, which registers it here at startup;
 * this module imports nothing, so every API client can use it without an
 * import cycle through the store.
 */

type SignInRecheck = () => Promise<boolean>;

let recheck: SignInRecheck | null = null;

/** Called once by the auth store. */
export function setSignInRecheck(fn: SignInRecheck): void {
  recheck = fn;
}

/**
 * Re-check the stored sign-in now. True when the token still holds (the same
 * token: a request may be retried with it), false otherwise.
 */
export function recheckSignIn(): Promise<boolean> {
  return recheck ? recheck() : Promise.resolve(false);
}

/**
 * A 401: the sign-in may need checking. Playback sees only the status of a
 * failed media load (media routes relay no 401 of their own), so it goes by
 * this alone; `workerFetch` also reads the body.
 */
export function isSignInRefusal(status: number): boolean {
  return status === 401;
}

/** The `error` code of the Worker's own sign-in refusal. */
export const SIGN_IN_REQUIRED = "sign-in-required";

/**
 * Whether a 401 is the Worker's own sign-in refusal. Reads a clone, so the
 * caller still gets the whole body.
 */
async function isWorkerSignInRefusal(response: Response): Promise<boolean> {
  if (!isSignInRefusal(response.status)) return false;
  try {
    const body = (await response.clone().json()) as { error?: unknown } | null;
    return body?.error === SIGN_IN_REQUIRED;
  } catch {
    return false;
  }
}

/**
 * `fetch`, retried once after the Worker's sign-in refusal and a successful
 * re-check. The body must be re-sendable (a string, FormData or Blob; not a
 * stream).
 */
export async function workerFetch(input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (!(await isWorkerSignInRefusal(response))) return response;
  if (!(await recheckSignIn())) return response;
  void response.body?.cancel().catch(() => undefined);
  return fetch(input, init);
}
