/**
 * aita's recordings through WebVPN. aita wants a yanhekt.cn Referer and, on
 * playlists and segments, a signature `t` made from the account's profile. A page
 * cannot set Referer, but `fetch` may name any address of its own origin as
 * `referrer`; inside WebVPN aita is one, and WebVPN turns it back into aita's own.
 */
import { AITA, WEBVPN, relayUrl } from "./address";
import { md5 } from "./md5";

export interface PlaySigner {
  userId: number;
  tenantId: number;
  /** The signing input. Never log it. */
  playSigningPhone: string;
}

/** WebVPN's own sign-in has ended (it answers with its login page, not a 401). */
export const WEBVPN_SIGNED_OUT = 440;

let signer: () => PlaySigner | null = () => null;
/** Who signs; asked for on every request, so a renewed session is used at once. */
export function signMediaAs(current: () => PlaySigner | null): void {
  signer = current;
}

/** Per path: every second signed for. */
const usedSeconds = new Map<string, Set<number>>();

/**
 * aita accepts a segment's `t` once, and two made for one path in the same
 * second are equal, so no path is signed twice with the same second. Earlier
 * seconds are fine: a `t` is good for about three hours.
 */
export function signPlayUrl(url: string, who: PlaySigner, now = Math.floor(Date.now() / 1000)): string {
  const path = new URL(url).pathname.slice(new URL(AITA).pathname.length);
  const used = usedSeconds.get(path) ?? new Set<number>();
  let seconds = now;
  while (used.has(seconds)) seconds--;
  usedSeconds.set(path, used.add(seconds));
  const phone = [...who.playSigningPhone].reverse().join("");
  return `${AITA}${path}?t=${who.userId}-${seconds}-${md5(`${path}${who.userId}${who.tenantId}${phone}${seconds}`)}`;
}

export const isAitaMedia = (url: string): boolean => url.startsWith(`${AITA}/play/`);

export const isWebvpnLogin = (response: Response): boolean =>
  response.url.startsWith(WEBVPN) && /^\/(login|fingerprint)$/.test(new URL(response.url).pathname);

/** The login page comes with 200; read as media it would be asked for again without a pause. */
function signedOut(response: Response): Response {
  void response.body?.cancel().catch(() => undefined);
  return new Response(null, { status: WEBVPN_SIGNED_OUT });
}

/** One file of this site's `/hls/` relay, which is behind WebVPN's sign-in too. */
export async function fetchRelay(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(relayUrl(url), { ...init, credentials: "same-origin" });
  return isWebvpnLogin(response) ? signedOut(response) : response;
}

/** One aita file. A 403 is signed again once: another tab may have spent the same `t`. */
export async function fetchAitaMedia(url: string, init: RequestInit = {}, retried = false): Promise<Response> {
  // The microphone file is outside the signature wall.
  const signed = !/\.aac$/i.test(url);
  const who = signed ? signer() : null;
  if (signed && !who) return new Response(null, { status: 401 });
  const response = await fetch(who ? signPlayUrl(url, who) : url, {
    ...init,
    credentials: "same-origin", // WebVPN's own cookie
    cache: "no-store",
    referrer: `${AITA}/`,
    referrerPolicy: "unsafe-url",
  });
  if (isWebvpnLogin(response)) return signedOut(response);
  if (response.status === 403 && signed && !retried) {
    void response.body?.cancel().catch(() => undefined);
    return fetchAitaMedia(url, init, true);
  }
  return response;
}

/**
 * `fetch` for measuring captions, which reads the microphone file and the screen
 * recording itself. Answers through WebVPN carry no length, so a HEAD is asked as
 * one byte, whose `Content-Range` names it.
 */
export async function editionFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isAitaMedia(url)) return fetchRelay(url, init);
  if (init.method !== "HEAD") return fetchAitaMedia(url, init);
  const response = await fetchAitaMedia(url, { ...init, method: "GET", headers: { Range: "bytes=0-0" } });
  void response.body?.cancel().catch(() => undefined);
  const size = /\/(\d+)$/.exec(response.headers.get("Content-Range") ?? "")?.[1];
  return new Response(null, size ? { headers: { "Content-Length": size } } : { status: response.ok ? 502 : response.status });
}
