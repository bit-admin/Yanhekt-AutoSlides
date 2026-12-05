/**
 * Playback's part of re-checking a sign-in that died while the page was open
 * (see lib/workerFetch.ts). Recorded media comes from this site's own Worker,
 * so a 401 there means the same thing as on any API call: check the sign-in
 * once, and let the player's own retry load the media again.
 *
 * hls.js: a load error answering 401 starts a re-check alongside the usual
 * error handling, whose retries (1 s, 2 s, 3 s apart) then find the sign-in
 * checked. Native HLS (Safari) never sees the status, so any error on the
 * element starts one, and the caller retries once it has answered.
 */
import type Hls from "hls.js";
import { ErrorTypes, Events, type ErrorData } from "hls.js";
import { isSignInRefusal, recheckSignIn } from "../../lib/workerFetch";

/** One re-check per player at most this often, so a stream failing for another reason does not keep asking. */
const MIN_GAP_MS = 10 * 60 * 1000;

/** A rate-limited re-check: false without asking when one ran in the last ten minutes. */
export function createPlaybackSignInRecheck(): () => Promise<boolean> {
  let last = -Infinity;
  return () => {
    const now = Date.now();
    if (now - last < MIN_GAP_MS) return Promise.resolve(false);
    last = now;
    return recheckSignIn();
  };
}

/** A load hls.js tried that our Worker refused with 401. */
export function isSignInRefusedLoad(data: ErrorData): boolean {
  return data.type === ErrorTypes.NETWORK_ERROR && isSignInRefusal(data.response?.code ?? 0);
}

/** Start a re-check whenever this instance's load is refused with 401. */
export function attachPlaybackSignInRecheck(hlsInstance: Hls): void {
  const recheck = createPlaybackSignInRecheck();
  hlsInstance.on(Events.ERROR, (_event, data) => {
    if (isSignInRefusedLoad(data)) void recheck();
  });
}
