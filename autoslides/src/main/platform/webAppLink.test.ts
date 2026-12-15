import { describe, expect, it } from 'vitest';
import { SUPPORT_URL, WEB_ORIGIN } from '@common/serviceUrls';
import type { StoredYanhe2Session } from './configService';
import { supportFormUrl, webAppSignInUrl } from './webAppLink';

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

describe('supportFormUrl', () => {
  const details = { version: '5.3.1', os: 'darwin', arch: 'arm64', electron: '45.4.1' };

  it('opens the support page with the token and this app\'s details', () => {
    const url = new URL(supportFormUrl(config(TOKEN, 'u1', {}), details));
    expect(`${url.origin}${url.pathname}`).toBe(SUPPORT_URL);
    expect([...url.searchParams]).toEqual([
      ['token', TOKEN],
      ['app', 'desktop'],
      ['version', '5.3.1'],
      ['os', 'darwin'],
      ['arch', 'arm64'],
      ['electron', '45.4.1'],
    ]);
  });

  it('sends no Yanhe 2.0 JWT, and no token when signed out', () => {
    expect(supportFormUrl(config(TOKEN, 'u1', {}), details)).not.toContain(JWT);
    for (const cfg of [config(null, 'u1', {}), undefined]) {
      const url = new URL(supportFormUrl(cfg, details));
      expect(url.searchParams.has('token')).toBe(false);
      expect(url.searchParams.get('app')).toBe('desktop');
    }
  });
});
