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

/** IT Center site: software page and the custom AI service docs. */
export const IT_CENTER_ORIGIN = 'https://it.ruc.edu.kg';

/** Support address, shown in About and used for feedback mail. */
export const SUPPORT_EMAIL = 'info@ruc.edu.kg';

/** GitHub `owner/name`: releases (app updates, course index) and issues. */
export const GITHUB_REPO = 'bit-admin/Yanhekt-AutoSlides';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;
/** AutoSlides Extractor (the C++ app) and AutoSlides Extractor Helper, built from one repository. */
export const EXTRACTOR_REPO = 'bit-admin/AutoSlides-Extractor';
export const EXTRACTOR_REPO_URL = `https://github.com/${EXTRACTOR_REPO}`;
export const EXTRACTOR_RELEASES_URL = `${EXTRACTOR_REPO_URL}/releases`;

/** Canonical legal documents on the web service. */
export const TERMS_URL = `${WEB_ORIGIN}/terms`;
export const COPYRIGHT_URL = `${WEB_ORIGIN}/copyright`;
export const DISCLOSURE_URL = `${WEB_ORIGIN}/disclosure`;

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

export const IT_CENTER_SOFTWARE_URL = `${IT_CENTER_ORIGIN}/zh/software`;
export const IT_CENTER_DOCS_URL = `${IT_CENTER_ORIGIN}/zh/docs`;

/** Host name only, for copy such as "the AutoSlides Index at search.…". */
export const INDEX_HOST = new URL(INDEX_ORIGIN).host;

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
