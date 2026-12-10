import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getName: () => 'AutoSlides', getVersion: () => '0.0.0', isPackaged: false } }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { ApiClient } from './apiClient';
import type { ConfigService } from './configService';

const TOKEN = '0123456789abcdef0123456789abcdef';

/** A client whose `/v1/user` answers with `code`. */
function clientAnswering(code: number) {
  const config = { getPreferAnonymousApiRequests: () => false } as unknown as ConfigService;
  const client = new ApiClient(config);
  const endpoints = (client as unknown as { endpoints: { user: (token: string) => Promise<unknown> } }).endpoints;
  endpoints.user = async () => ({ status: 200, body: { code, message: '', data: { badge: '7001', nickname: 'n' } } });
  return client;
}

describe('verifyToken and the API credential', () => {
  it('makes sure of a credential for an accepted token, reusing a held one (never forcing a new one)', async () => {
    const client = clientAnswering(0);
    const issuer = { credentialFor: vi.fn(async () => 'cred'), refresh: vi.fn(async () => 'new') };
    client.setCredentialIssuer(issuer);

    expect(await client.verifyToken(TOKEN)).toMatchObject({ valid: true, userData: { badge: '7001' } });
    expect(issuer.credentialFor).toHaveBeenCalledWith(TOKEN);
    expect(issuer.refresh).not.toHaveBeenCalled();
  });

  it('asks for nothing when Yanhekt refuses the token', async () => {
    const client = clientAnswering(61101113);
    const issuer = { credentialFor: vi.fn(async () => 'cred') };
    client.setCredentialIssuer(issuer);

    expect(await client.verifyToken(TOKEN)).toMatchObject({ valid: false });
    expect(issuer.credentialFor).not.toHaveBeenCalled();
  });

  it('never fails the check when the credential cannot be had', async () => {
    const client = clientAnswering(0);
    client.setCredentialIssuer({ credentialFor: async () => { throw new Error('offline'); } });
    expect(await client.verifyToken(TOKEN)).toMatchObject({ valid: true });
  });
});
