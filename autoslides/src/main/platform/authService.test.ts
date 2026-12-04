/**
 * `MainAuthService` sign-in: no trusted-device cookies in or out (BIT's
 * trusted-device manager is off), and the Yanhe 2.0 leg.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isPackaged: true } }));

const casFlowMock = vi.hoisted(() => ({
  startPasswordSignIn: vi.fn(),
  finishSecondFactor: vi.fn(),
}));

vi.mock('./campusSso/casFlow', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./campusSso/casFlow')>()),
  ...casFlowMock,
}));

import { MainAuthService } from './authService';
import type { ConfigService } from './configService';
import type { Yanhe2Service } from './yanhe2/yanhe2Service';

let retiredDeleted: number;

function configService(): ConfigService {
  return {
    deleteRetiredSsoDeviceCookies: () => {
      retiredDeleted++;
    },
  } as unknown as ConfigService;
}

beforeEach(() => {
  retiredDeleted = 0;
  casFlowMock.startPasswordSignIn.mockReset();
  casFlowMock.finishSecondFactor.mockReset();
});

describe('MainAuthService trusted-device cookies (retired)', () => {
  it('deletes what an older build stored at launch', () => {
    new MainAuthService(configService());
    expect(retiredDeleted).toBe(1);
  });

  it('signs in with no device cookies and asks for no trust or fingerprint', async () => {
    casFlowMock.startPasswordSignIn.mockResolvedValue({
      kind: 'signed_in',
      tokens: { yanhekt: 'a'.repeat(32) },
      durableCookies: [{ name: 'x', value: 'y', host: 'sso.bit.edu.cn', path: '/', expiresAt: Date.now() + 1000 }],
    });

    const result = await new MainAuthService(configService()).loginAndGetToken('user', 'pass');

    expect(result.success).toBe(true);
    const [, , seed, options] = casFlowMock.startPasswordSignIn.mock.calls[0];
    expect(seed).toEqual([]);
    expect(options).not.toHaveProperty('trustDevice');
    expect(options).not.toHaveProperty('riskFingerprint');
  });
});

describe('MainAuthService Yanhe 2.0', () => {
  const adopt = vi.fn();
  const yanhe2 = { adopt } as unknown as Yanhe2Service;
  let withMain = true;

  function config(): ConfigService {
    return {
      ...configService(),
      getYanhe2SignInWithMain: () => withMain,
      getAutoSignIn: () => true,
      getRememberPassword: () => true,
      getSavedLogins: () => [],
    } as unknown as ConfigService;
  }

  beforeEach(() => {
    withMain = true;
    adopt.mockReset();
  });

  it('asks the main sign-in for a Yanhe 2.0 token too, and stores it unbound to a badge', async () => {
    casFlowMock.startPasswordSignIn.mockResolvedValue({
      kind: 'signed_in',
      tokens: { yanhekt: 'a'.repeat(32), yanhe2: 'jwt' },
      durableCookies: [],
    });
    adopt.mockResolvedValue({ success: true, account: '1120230001', expiresAt: 1 });

    const result = await new MainAuthService(config(), yanhe2).loginAndGetToken('user', 'pass');

    expect(casFlowMock.startPasswordSignIn.mock.calls[0][3]).toEqual({ target: 'yanhekt', alsoYanhe2: true });
    expect(adopt).toHaveBeenCalledWith('jwt', null);
    expect(result).toEqual({ success: true, token: 'a'.repeat(32) });
  });

  it('does not ask when the setting is off', async () => {
    withMain = false;
    casFlowMock.startPasswordSignIn.mockResolvedValue({
      kind: 'signed_in',
      tokens: { yanhekt: 'a'.repeat(32) },
      durableCookies: [],
    });

    await new MainAuthService(config(), yanhe2).loginAndGetToken('user', 'pass');

    expect(casFlowMock.startPasswordSignIn.mock.calls[0][3]).toEqual({ target: 'yanhekt', alsoYanhe2: false });
    expect(adopt).not.toHaveBeenCalled();
  });

  it('keeps the main sign-in when storing Yanhe 2.0 fails', async () => {
    casFlowMock.startPasswordSignIn.mockResolvedValue({
      kind: 'signed_in',
      tokens: { yanhekt: 'a'.repeat(32), yanhe2: 'jwt' },
      durableCookies: [],
    });
    adopt.mockRejectedValue(new Error('offline'));

    const result = await new MainAuthService(config(), yanhe2).loginAndGetToken('user', 'pass');

    expect(result.success).toBe(true);
  });

  it('binds a Yanhe 2.0-only sign-in to the expected account', async () => {
    casFlowMock.startPasswordSignIn.mockResolvedValue({
      kind: 'signed_in',
      tokens: { yanhe2: 'jwt' },
      durableCookies: [],
    });
    adopt.mockResolvedValue({ success: false, reason: 'account_mismatch' });

    const result = await new MainAuthService(config(), yanhe2).yanhe2Login('1120230001', 'other', 'pass');

    expect(casFlowMock.startPasswordSignIn.mock.calls[0][3]).toEqual({ target: 'yanhe2' });
    expect(adopt).toHaveBeenCalledWith('jwt', '1120230001');
    expect(result.reason).toBe('account_mismatch');
  });

  it('skips auto sign-in without a saved password', async () => {
    const result = await new MainAuthService(config(), yanhe2).yanhe2AutoSignIn('1120230001');

    expect(result).toEqual({ success: false, reason: 'auto_sign_in_unavailable' });
    expect(casFlowMock.startPasswordSignIn).not.toHaveBeenCalled();
  });
});
