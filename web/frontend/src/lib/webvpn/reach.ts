import { WEBVPN, webvpnAddress } from "./address";

const TIMEOUT_MS = 4000;

/**
 * Whether this browser can open WebVPN. On campus it often cannot, because the
 * school's DNS has no address for the name. A page cannot read DNS, so this asks
 * WebVPN for its icon: any answer counts, and why there was none stays unknown.
 */
export async function canReachWebvpn(): Promise<boolean> {
  try {
    await fetch(`${WEBVPN}/favicon.ico`, {
      mode: "no-cors",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return true;
  } catch {
    return false;
  }
}

/** The WebVPN edition's address for `/vpn`, whose hash may name the page to open there (`#/recorded`). */
export async function editionAddress(origin: string, hash: string): Promise<string> {
  return (await webvpnAddress(`${origin}/webvpn/`)) + (hash.startsWith("#/") ? hash : "");
}
