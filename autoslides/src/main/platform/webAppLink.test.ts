import { describe, expect, it } from 'vitest';
import { WEB_ORIGIN } from '@common/serviceUrls';
import type { StoredYanhe2Session } from './configService';
import { webAppSignInUrl } from './webAppLink';

const NOW = 1_800_000_000_000;
const TOKEN = 'a'.repeat(32);
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJhY2NvdW50IjoiMSJ9.c2ln';

function config(token: string | null, badge: string | null, session: Partial<StoredYanhe2Session> | null) {
  return {
    getAuthToken: () => token,
    getCurrentAccountBadge: () => badge,
    getYanhe2Session: (account: string) =>
      account === badge && session
        ? { jwt: JWT, expiresAt: NOW + 60_000, userId: 7, tenantId: 21, playSigningPhone: '', ...session }
        : null,
  };
}

describe('webAppSignInUrl', () => {
  it('sends both sign-ins when Yanhe 2.0 is live for the current account', () => {
    const url = new URL(webAppSignInUrl(config(TOKEN, 'u1', {}), NOW));
    expect(url.origin).toBe(new URL(WEB_ORIGIN).origin);
    expect([...url.searchParams]).toEqual([['v', '2'], ['token', TOKEN], ['jwt', JWT]]);
  });

  it('sends Yanhekt only without a live Yanhe 2.0 session', () => {
    for (const cfg of [
      config(TOKEN, 'u1', null),
      config(TOKEN, 'u1', { expiresAt: 0 }),
      config(TOKEN, 'u1', { expiresAt: NOW - 1 }),
      config(TOKEN, 'u1', { userId: 0 }),
      config(TOKEN, null, {}),
    ]) {
      expect([...new URL(webAppSignInUrl(cfg, NOW)).searchParams]).toEqual([['v', '2'], ['token', TOKEN]]);
    }
  });

  it('opens the bare origin when signed out', () => {
    expect(webAppSignInUrl(config(null, 'u1', {}), NOW)).toBe(WEB_ORIGIN);
    expect(webAppSignInUrl(undefined, NOW)).toBe(WEB_ORIGIN);
  });
});
