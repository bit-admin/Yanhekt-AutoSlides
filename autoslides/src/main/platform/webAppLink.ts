import { webAppUrl, webSupportUrl, type SupportAppDetails } from '@common/serviceUrls';
import type { ConfigService } from './configService';

type LinkConfig = Pick<ConfigService, 'getAuthToken' | 'getCurrentAccountBadge' | 'getYanhe2Session'>;

/**
 * The "Open AutoSlides Web" link: the current Yanhekt token and, when this
 * account also has a live Yanhe 2.0 session, its JWT. Built in main because
 * the JWT is never sent to a renderer except for the Settings field. The web
 * only fills its paste fields from the link; the user still presses Verify.
 */
export function webAppSignInUrl(config: LinkConfig | undefined, now = Date.now()): string {
  const token = config?.getAuthToken() ?? null;
  if (!config || !token) return webAppUrl(null);
  const badge = config.getCurrentAccountBadge();
  const session = badge ? config.getYanhe2Session(badge) : null;
  const live = session?.jwt && session.userId && session.expiresAt > now ? session.jwt : null;
  return webAppUrl(token, live);
}

/**
 * The Contact Support link: this app's details and the current account's
 * Yanhekt token (none when signed out). Built in main like the link above, so
 * the token never passes through a renderer.
 */
export function supportFormUrl(config: Pick<ConfigService, 'getAuthToken'> | undefined, details: SupportAppDetails): string {
  return webSupportUrl(config?.getAuthToken() ?? null, details);
}
