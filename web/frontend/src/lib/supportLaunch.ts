/**
 * What the desktop app's Contact Support link hands this page:
 *
 *   /support?token=<Yanhekt token>&app=desktop&version=5.3.1&os=darwin&arch=arm64&electron=45.4.1
 *
 * The token is the desktop account's own, for this page only: it checks the
 * account and sends the one message, and is never stored or used to sign the
 * browser in (that is what the plain `?token=` link to the home page is for).
 * It is read once at startup, before anything else runs, and taken out of the
 * address bar; the other fields stay, so a reload still knows which app the
 * message is about.
 */
import { cleanClientInfo, type SupportClientInfo, type SupportProduct } from "../../../shared/support";
import { SUPPORT_PATH } from "./feedbackLinks";

const TOKEN_RE = /^[0-9a-f]{32}$/i;

export interface SupportLaunch {
  /** The desktop account's token, or null (none, or not a token). */
  token: string | null;
  /** The app the link came from, or null. */
  product: SupportProduct | null;
  /** The desktop app's details (version, OS, architecture, Electron). */
  client: SupportClientInfo;
}

const EMPTY: SupportLaunch = { token: null, product: null, client: {} };

export function parseSupportLaunch(params: URLSearchParams): SupportLaunch {
  const token = params.get("token")?.trim() ?? "";
  const app = params.get("app");
  const product: SupportProduct | null = app === "desktop" || app === "web" ? app : null;
  const client =
    product === "desktop"
      ? cleanClientInfo({
          version: params.get("version"),
          os: params.get("os"),
          arch: params.get("arch"),
          electron: params.get("electron"),
        })
      : {};
  return { token: TOKEN_RE.test(token) ? token : null, product, client };
}

let launch: SupportLaunch = EMPTY;

/** Whether a URL is Contact Support's page (the auth store leaves its `?token=` alone). */
export function isSupportPath(pathname: string): boolean {
  return pathname === SUPPORT_PATH || pathname === `${SUPPORT_PATH}/`;
}

/** Startup, synchronous: on the support page, keep the link's fields and drop the token from the address bar. */
export function captureSupportLaunch(): void {
  const url = new URL(window.location.href);
  if (!isSupportPath(url.pathname)) return;
  launch = parseSupportLaunch(url.searchParams);
  if (!url.searchParams.has("token")) return;
  url.searchParams.delete("token");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/** The link's fields. The token is handed out once: a second caller (the page set up again) gets none. */
export function takeSupportLaunch(): SupportLaunch {
  const taken = launch;
  launch = { ...launch, token: null };
  return taken;
}
