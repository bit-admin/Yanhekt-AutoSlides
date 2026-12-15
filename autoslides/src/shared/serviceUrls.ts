/**
 * Where AutoSlides' own services live: every first-party host, URL and address
 * the app opens or calls, in one file, so a domain move is an edit here.
 *
 * The app calls one host for its own services: {@link API_ORIGIN}. The other
 * origins here are what it opens in a browser or shows to the user.
 *
 * Third-party hosts (Yanhekt, Yanhe 2.0, Notion, the GitHub mirror proxy) stay
 * with the code that talks to them. Copies outside this package keep their own
 * literals: the `shareLink` drift group (`share/`, `web/`), packaging metadata
 * (`package.json` author, `electron-builder.yml` maintainer,
 * `resources/license.rtf`), and tests that feed a real host in as input.
 *
 * Constants only, no imports: main, preload, the renderer and the CLI all read it.
 */

/**
 * AutoSlides API: the one host the app calls for its own services (credential,
 * builtin AI, short links, Index). Main may point a development build
 * elsewhere (`platform/apiHost.ts`).
 */
export const API_ORIGIN = 'https://api.yanhekt.org';

/** AutoSlides Web (the browser app). Hosts the canonical legal pages. */
export const WEB_ORIGIN = 'https://www.yanhekt.org';

/** Slide share: the `/v1` viewer that share links open. */
export const SHARE_ORIGIN = 'https://share.yanhekt.org';

/** AutoSlides Index: the Index site, opened from the menus. */
export const INDEX_ORIGIN = 'https://search.yanhekt.org';

/** Support address, shown in About and used for feedback mail. */
export const SUPPORT_EMAIL = 'support@yanhekt.org';

/** GitHub `owner/name`: releases (app updates, course index) and issues. */
export const GITHUB_REPO = 'bit-admin/Yanhekt-AutoSlides';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;
/** AutoSlides Extractor (the C++ app) and AutoSlides Extractor Helper, built from one repository. */
export const EXTRACTOR_REPO = 'bit-admin/AutoSlides-Extractor';
export const EXTRACTOR_REPO_URL = `https://github.com/${EXTRACTOR_REPO}`;
export const EXTRACTOR_RELEASES_URL = `${EXTRACTOR_REPO_URL}/releases`;

/** Contact Support on the web service: a message to the team, sent by email (Feedback menu). */
export const SUPPORT_URL = `${WEB_ORIGIN}/support`;

/** Desktop Apps page on the web service: the app's official website (menus). */
export const APPS_URL = `${WEB_ORIGIN}/apps`;
/** Documentation on the web service: the menus and Settings → AI (custom service guides). */
export const DOCS_URL = `${WEB_ORIGIN}/docs`;

/** Canonical legal documents on the web service. */
export const TERMS_URL = `${WEB_ORIGIN}/terms`;
export const COPYRIGHT_URL = `${WEB_ORIGIN}/copyright`;

/** API paths, under {@link API_ORIGIN}. */
export const API_PATHS = {
  /** Exchanges the Yanhekt token for the app's credential. */
  verifyToken: '/api/verify-token',
  /** Built-in AI (OpenAI-compatible): `/model` and `/chat/completions` below it. */
  builtinAi: '/v1',
  /** Short links: `/get`, `/meta`, `/shorten`. */
  share: '/api/share',
  /** The online Index. */
  index: '/api/index',
} as const;

/** Host name only, for copy such as "the AutoSlides Index at search.…". */
export const INDEX_HOST = new URL(INDEX_ORIGIN).host;

/** What the support page is told about this app. */
export interface SupportAppDetails {
  version: string;
  /** `process.platform`. */
  os: string;
  /** `process.arch`. */
  arch: string;
  electron: string;
}

/**
 * Contact Support, with this app's details and, when signed in, the Yanhekt
 * token: the page uses it to check who is writing and to send that one
 * message, and never signs the browser in with it. Signed out: no token, and
 * the page asks for a sign-in. Build it in main (`platform/webAppLink.ts`).
 */
export function webSupportUrl(token: string | null, details: SupportAppDetails): string {
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  params.set('app', 'desktop');
  params.set('version', details.version);
  params.set('os', details.os);
  params.set('arch', details.arch);
  params.set('electron', details.electron);
  return `${SUPPORT_URL}?${params}`;
}

/**
 * AutoSlides Web, signed in when a Yanhekt token is given: the web fills its
 * token sign-in from `?v=2&token=` on load, plus `&jwt=` with a Yanhe 2.0 JWT
 * (the bookmarklet's version 2 shape). A bare `?token=` still works there but
 * shows an outdated notice. No Yanhe 2.0 JWT: no Yanhe 2.0 field at all, which
 * the web reads as "nothing to say", not "not found". Signed out: bare origin.
 * Build it in main (`platform/webAppLink.ts`): the JWT never reaches a renderer.
 */
export function webAppUrl(token?: string | null, yanhe2Jwt?: string | null): string {
  if (!token) return WEB_ORIGIN;
  const jwt = yanhe2Jwt ? `&jwt=${encodeURIComponent(yanhe2Jwt)}` : '';
  return `${WEB_ORIGIN}?v=2&token=${encodeURIComponent(token)}${jwt}`;
}
