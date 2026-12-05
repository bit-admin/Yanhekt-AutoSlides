/**
 * `fetch` for this site's own Worker (`/api/*`), recovering from a sign-in
 * that died while the page was open.
 *
 * The page checks the stored token once per visit and then trusts it, but a
 * token can stop working while a tab sits open: it expires, or the account
 * signs out elsewhere. When the Worker answers HTTP 401, the request re-checks
 * the sign-in once (`/api/yanhekt/v1/user`, shared by every caller that hits
 * a 401 at the same moment) and, if the token still holds, retries itself
 * once. A second 401, or a re-check that finds the token dead, is returned as
 * it is: the re-check has already started the usual signed-out handling.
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

/** A 401 from our Worker: the sign-in needs checking before anything else goes out. */
export function isSignInRefusal(status: number): boolean {
  return status === 401;
}

/**
 * `fetch`, retried once after a 401 and a successful sign-in re-check. The
 * body must be re-sendable (a string, FormData or Blob; not a stream).
 */
export async function workerFetch(input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (!isSignInRefusal(response.status)) return response;
  if (!(await recheckSignIn())) return response;
  void response.body?.cancel().catch(() => undefined);
  return fetch(input, init);
}
