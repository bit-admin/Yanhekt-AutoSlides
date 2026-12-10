import { app } from 'electron';
import { API_ORIGIN } from '@common/serviceUrls';
import { appUserAgent } from '@main/infra/appUserAgent';
import { revealKey, type HiddenKey } from './courseIndex/clientKey';

/** Client header value from the build, hidden as the index identity is; null in a build without one. */
declare const __AUTOSLIDES_CK__: HiddenKey | null;

/** The client header's name. */
export const CLIENT_HEADER = 'X-Client-Key';

/**
 * The API origin: {@link API_ORIGIN}, or in a development build
 * `AUTOSLIDES_API_ORIGIN` when set (a local copy of the API). A packaged
 * build ignores the variable.
 */
export function apiOrigin(): string {
  const override = app.isPackaged ? '' : (process.env.AUTOSLIDES_API_ORIGIN ?? '').trim();
  if (override) {
    try {
      return new URL(override).origin;
    } catch {
      /* not a URL: use the real host */
    }
  }
  return API_ORIGIN;
}

/** The client header value from the build, or null without one. */
export function clientHeaderValue(): string | null {
  const hidden = typeof __AUTOSLIDES_CK__ === 'undefined' ? null : __AUTOSLIDES_CK__;
  if (!hidden || typeof hidden !== 'object') return null;
  return revealKey(hidden) || null;
}

/** Headers every API request carries: the app User-Agent and the client header (when the build has one). */
export function apiBaseHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'User-Agent': appUserAgent() };
  const value = clientHeaderValue();
  if (value) headers[CLIENT_HEADER] = value;
  return headers;
}
