import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_ORIGIN } from '@common/serviceUrls';

vi.mock('electron', () => ({ app: { getName: () => 'AutoSlides', getVersion: () => '0.0.0', isPackaged: true } }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('@main/infra/http', () => ({ httpFetch: vi.fn() }));

import { ApiCredentialError, ApiCredentialService, ApiRateLimitError, rateLimitKind, retryAfterSeconds } from './apiCredential';
import { CLIENT_HEADER } from './apiHost';
import { hideKey } from './courseIndex/clientKey';

const TOKEN = '0123456789abcdef0123456789abcdef';
const OTHER = 'fedcba9876543210fedcba9876543210';
const NOW = 1_800_000_000_000;
const VERIFY = `${API_ORIGIN}/api/verify-token`;

type Call = { url: string; init: RequestInit };

/** A fake API: verify-token answers from `issue`, other paths from `answer`. */
function fakeApi(opts: {
  issue?: (token: string, n: number) => Response | Promise<Response>;
  answer?: (url: string, auth: string, n: number) => Response;
} = {}) {
  const calls: Call[] = [];
  let issued = 0;
  let answered = 0;
  const fetch = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const auth = (init.headers as Record<string, string>).Authorization ?? (init.headers as Record<string, string>).authorization;
    if (String(url) === VERIFY) {
      issued += 1;
      if (opts.issue) return opts.issue(auth.slice('Bearer '.length), issued);
      return Response.json({ valid: true, credential: `cred-${issued}`, expiresAt: NOW / 1000 + 21600 });
    }
    answered += 1;
    return opts.answer ? opts.answer(String(url), auth, answered) : Response.json({ ok: true });
  });
  return { fetch, calls, verifyCalls: () => calls.filter((c) => c.url === VERIFY) };
}

let now = NOW;
const service = (api: ReturnType<typeof fakeApi>) => new ApiCredentialService({ fetch: api.fetch as never, now: () => now });

beforeEach(() => {
  now = NOW;
  vi.stubGlobal('__AUTOSLIDES_CK__', hideKey('fake-client-key'));
});
afterEach(() => vi.unstubAllGlobals());

describe('ApiCredentialService', () => {
  it('exchanges the token as verify-token\'s Bearer, with no body, and holds the credential', async () => {
    const api = fakeApi();
    const creds = service(api);
    expect(await creds.credentialFor(TOKEN)).toBe('cred-1');
    expect(await creds.credentialFor(TOKEN)).toBe('cred-1');
    const [verify] = api.verifyCalls();
    expect(api.verifyCalls()).toHaveLength(1);
    expect(verify.init.method).toBe('POST');
    expect(verify.init.body).toBeUndefined();
    expect(verify.init.headers).toMatchObject({
      Authorization: `Bearer ${TOKEN}`,
      [CLIENT_HEADER]: 'fake-client-key',
      'User-Agent': expect.stringMatching(/^AutoSlides\/0\.0\.0 /),
    });
  });

  it('asks again when less than 10 minutes are left', async () => {
    const api = fakeApi();
    const creds = service(api);
    await creds.credentialFor(TOKEN);
    now = NOW + (21600 - 11 * 60) * 1000;
    expect(await creds.credentialFor(TOKEN)).toBe('cred-1');
    now = NOW + (21600 - 9 * 60) * 1000;
    expect(await creds.credentialFor(TOKEN)).toBe('cred-2');
  });

  it('refresh always asks', async () => {
    const api = fakeApi();
    const creds = service(api);
    await creds.credentialFor(TOKEN);
    expect(await creds.refresh(TOKEN)).toBe('cred-2');
    expect(await creds.credentialFor(TOKEN)).toBe('cred-2');
  });

  it('shares one flight per token', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const api = fakeApi({
      issue: async (_t, n) => {
        await gate;
        return Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 });
      },
    });
    const creds = service(api);
    const all = Promise.all([creds.credentialFor(TOKEN), creds.refresh(TOKEN), creds.credentialFor(TOKEN), creds.credentialFor(OTHER)]);
    release();
    expect(await all).toEqual(['cred-1', 'cred-1', 'cred-1', 'cred-2']);
    expect(api.verifyCalls()).toHaveLength(2);
  });

  it('a refused token gives null and keeps nothing', async () => {
    let valid = true;
    const api = fakeApi({
      issue: (_t, n) => (valid
        ? Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 })
        : Response.json({ valid: false })),
    });
    const creds = service(api);
    await creds.credentialFor(TOKEN);
    valid = false;
    expect(await creds.refresh(TOKEN)).toBeNull();
    valid = true;
    expect(await creds.credentialFor(TOKEN)).toBe('cred-3');
  });

  it('a network failure or 5xx gives null and keeps nothing', async () => {
    let mode: 'throw' | '502' | 'ok' = 'throw';
    const api = fakeApi({
      issue: (_t, n) => {
        if (mode === 'throw') throw new TypeError('offline');
        if (mode === '502') return Response.json({ error: 'upstream-unavailable' }, { status: 502 });
        return Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 });
      },
    });
    const creds = service(api);
    expect(await creds.credentialFor(TOKEN)).toBeNull();
    now += 30_001;
    mode = '502';
    expect(await creds.credentialFor(TOKEN)).toBeNull();
    now += 30_001;
    mode = 'ok';
    expect(await creds.credentialFor(TOKEN)).toBe('cred-3');
  });

  it('believes a failed answer for 30 s: every caller meanwhile gets it without a new verify-token', async () => {
    let up = false;
    const api = fakeApi({
      issue: (_t, n) => {
        if (!up) throw new TypeError('offline');
        return Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 });
      },
    });
    const creds = service(api);
    await expect(creds.apiFetch(TOKEN, '/api/index/terms')).rejects.toMatchObject({ code: 'unavailable' });
    up = true;
    now += 29_000;
    await expect(creds.apiFetch(TOKEN, '/api/index/courses/1/sessions')).rejects.toMatchObject({ code: 'unavailable' });
    expect(await creds.credentialFor(TOKEN)).toBeNull();
    expect(await creds.refresh(TOKEN)).toBeNull();
    expect(api.verifyCalls()).toHaveLength(1);
    // Another account is not held back, and the hold ends after 30 s.
    expect(await creds.credentialFor(OTHER)).toBe('cred-2');
    now += 1_001;
    expect((await creds.apiFetch(TOKEN, '/api/index/terms')).status).toBe(200);
    expect(api.verifyCalls()).toHaveLength(3);
  });

  it('does not hold a refused token, and retainOnly drops other tokens\' holds', async () => {
    let answer: 'refuse' | 'down' | 'ok' = 'refuse';
    const api = fakeApi({
      issue: (_t, n) => {
        if (answer === 'refuse') return Response.json({ valid: false });
        if (answer === 'down') return Response.json({ error: 'upstream-unavailable' }, { status: 502 });
        return Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 });
      },
    });
    const creds = service(api);
    await expect(creds.requireCredential(TOKEN)).rejects.toMatchObject({ code: 'rejected' });
    answer = 'down';
    await expect(creds.requireCredential(TOKEN)).rejects.toMatchObject({ code: 'unavailable' });
    expect(api.verifyCalls()).toHaveLength(2);
    creds.retainOnly(OTHER);
    answer = 'ok';
    expect(await creds.requireCredential(TOKEN)).toBe('cred-3');
  });

  it('reads 400 bad-token as refused, and other 400s as unavailable', async () => {
    const bad = fakeApi({ issue: () => Response.json({ error: 'bad-token' }, { status: 400 }) });
    await expect(service(bad).requireCredential(TOKEN)).rejects.toMatchObject({ code: 'rejected' });
    const other = fakeApi({ issue: () => Response.json({ error: 'something' }, { status: 400 }) });
    await expect(service(other).requireCredential(TOKEN)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('keeps a blocked account apart from a refused token, says so, and forgets it once served again', async () => {
    let answer: 'blocked' | 'down' | 'ok' = 'blocked';
    const api = fakeApi({
      issue: (_t, n) => {
        if (answer === 'blocked') return Response.json({ valid: false, blocked: true });
        if (answer === 'down') return Response.json({ error: 'upstream-unavailable' }, { status: 502 });
        return Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 });
      },
    });
    const creds = service(api);
    const changed = vi.fn();
    creds.onAccountBlockedChange(changed);
    expect(creds.isAccountBlocked(TOKEN)).toBe(false);
    await expect(creds.requireCredential(TOKEN)).rejects.toMatchObject({ code: 'account-blocked' });
    expect(creds.isAccountBlocked(TOKEN)).toBe(true);
    expect(creds.isAccountBlocked(OTHER)).toBe(false);
    expect(creds.isAccountBlocked(null)).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
    // Held for 30 s like the other failures.
    await expect(creds.requireCredential(TOKEN)).rejects.toMatchObject({ code: 'account-blocked' });
    expect(api.verifyCalls()).toHaveLength(1);
    // An unreachable API says nothing about the account.
    now += 30_001;
    answer = 'down';
    await expect(creds.requireCredential(TOKEN)).rejects.toMatchObject({ code: 'unavailable' });
    expect(creds.isAccountBlocked(TOKEN)).toBe(true);
    now += 30_001;
    answer = 'ok';
    expect(await creds.requireCredential(TOKEN)).toBe('cred-3');
    expect(creds.isAccountBlocked(TOKEN)).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('retainOnly forgets another account\'s block and keeps the active one\'s', async () => {
    const creds = service(fakeApi({ issue: () => Response.json({ valid: false, blocked: true }) }));
    await creds.credentialFor(TOKEN);
    creds.retainOnly(TOKEN);
    expect(creds.isAccountBlocked(TOKEN)).toBe(true);
    const changed = vi.fn();
    creds.onAccountBlockedChange(changed);
    creds.retainOnly(OTHER);
    expect(creds.isAccountBlocked(TOKEN)).toBe(false);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('reads a block or challenge page as blocked', async () => {
    const pages = [
      () => new Response('<!DOCTYPE html><title>Just a moment...</title>', { status: 403, headers: { 'Content-Type': 'text/html' } }),
      () => new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }),
      () => new Response('<html><body>Access denied</body></html>', { status: 403 }),
    ];
    for (const page of pages) {
      await expect(service(fakeApi({ issue: page })).requireCredential(TOKEN)).rejects.toMatchObject({ code: 'blocked' });
    }
    const plain = fakeApi({ issue: () => new Response('error code: 1015', { status: 429, headers: { 'Content-Type': 'text/plain' } }) });
    await expect(service(plain).requireCredential(TOKEN)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('requireCredential says signed-out without a token, and sends nothing', async () => {
    const api = fakeApi();
    await expect(service(api).requireCredential(null)).rejects.toMatchObject({ code: 'signed-out' });
    expect(api.calls).toHaveLength(0);
  });

  it('retainOnly drops every credential but the active token\'s', async () => {
    const api = fakeApi();
    const creds = service(api);
    await creds.credentialFor(TOKEN);
    await creds.credentialFor(OTHER);
    creds.retainOnly(OTHER);
    expect(await creds.credentialFor(OTHER)).toBe('cred-2');
    expect(await creds.credentialFor(TOKEN)).toBe('cred-3');
    creds.retainOnly(null);
    expect(await creds.credentialFor(OTHER)).toBe('cred-4');
  });

  it('keeps nothing from a verify-token that ends after the active token changed to another', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const api = fakeApi({
      issue: async (token, n) => {
        if (token === TOKEN) await gate;
        return Response.json({ valid: true, credential: `cred-${n}`, expiresAt: NOW / 1000 + 21600 });
      },
    });
    const creds = service(api);
    const late = creds.credentialFor(TOKEN);
    creds.retainOnly(OTHER);
    release();
    expect(await late).toBe('cred-1'); // its caller still gets the answer
    expect(await creds.credentialFor(TOKEN)).toBe('cred-2'); // but nothing was kept

    // The token kept by retainOnly, or a flight started after it, does keep its credential.
    const same = creds.credentialFor(OTHER);
    creds.retainOnly(OTHER);
    expect(await same).toBe('cred-3');
    expect(await creds.credentialFor(OTHER)).toBe('cred-3');
    expect(api.verifyCalls()).toHaveLength(3);
  });
});

describe('apiFetch', () => {
  it('sends the credential, the User-Agent and the client header to the API host, never the token', async () => {
    const api = fakeApi();
    const creds = service(api);
    await creds.apiFetch(TOKEN, '/api/index/terms', { headers: { Accept: 'application/json' } });
    const call = api.calls.find((c) => c.url !== VERIFY)!;
    expect(call.url).toBe(`${API_ORIGIN}/api/index/terms`);
    expect(call.init.headers).toEqual({
      accept: 'application/json',
      authorization: 'Bearer cred-1',
      'user-agent': expect.stringMatching(/^AutoSlides\/0\.0\.0 /),
      'x-client-key': 'fake-client-key',
    });
    expect(JSON.stringify(call.init)).not.toContain(TOKEN);
  });

  it('leaves the client header out when the build has none', async () => {
    vi.stubGlobal('__AUTOSLIDES_CK__', null);
    const api = fakeApi();
    await service(api).apiFetch(TOKEN, '/api/index/terms');
    for (const call of api.calls) {
      expect(Object.keys(call.init.headers as Record<string, string>).map((k) => k.toLowerCase())).not.toContain('x-client-key');
    }
  });

  it('on 401 credential-required gets a new credential and retries once', async () => {
    const api = fakeApi({
      answer: (_u, auth) => (auth === 'Bearer cred-1'
        ? Response.json({ error: 'credential-required' }, { status: 401 })
        : Response.json({ ok: true })),
    });
    const res = await service(api).apiFetch(TOKEN, '/api/share/get?id=x');
    expect(res.status).toBe(200);
    expect(api.verifyCalls()).toHaveLength(2);
  });

  it('on 403 blocked for a held credential asks once more, and learns the account is blocked', async () => {
    const api = fakeApi({
      issue: (_t, n) => (n === 1
        ? Response.json({ valid: true, credential: 'cred-1', expiresAt: NOW / 1000 + 21600 })
        : Response.json({ valid: false, blocked: true })),
      answer: () => Response.json({ error: 'blocked' }, { status: 403 }),
    });
    const creds = service(api);
    await expect(creds.apiFetch(TOKEN, '/api/index/terms')).rejects.toMatchObject({ code: 'account-blocked' });
    expect(creds.isAccountBlocked(TOKEN)).toBe(true);
    await expect(creds.apiFetch(TOKEN, '/api/index/terms')).rejects.toMatchObject({ code: 'account-blocked' });
    expect(api.calls.filter((c) => c.url !== VERIFY)).toHaveLength(1);

    const other = fakeApi({ answer: () => Response.json({ error: 'nope' }, { status: 403 }) });
    expect((await service(other).apiFetch(TOKEN, '/x')).status).toBe(403);
    expect(other.verifyCalls()).toHaveLength(1);
  });

  it('gives each request its own timeoutMs, never spent on the wait for a credential', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const api = fakeApi({
      answer: (_u, auth) => (auth === 'Bearer cred-1'
        ? Response.json({ error: 'credential-required' }, { status: 401 })
        : Response.json({ ok: true })),
    });
    await service(api).apiFetch(TOKEN, '/api/index/terms', { timeoutMs: 10_000 });
    const sent = api.calls.filter((c) => c.url !== VERIFY);
    expect(sent).toHaveLength(2);
    expect(sent[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(sent[1].init.signal).toBeInstanceOf(AbortSignal);
    expect(sent[0].init.signal).not.toBe(sent[1].init.signal);
    expect(sent.every((c) => !('timeoutMs' in c.init))).toBe(true);
    expect(timeout.mock.calls.filter(([ms]) => ms === 10_000)).toHaveLength(2);
    timeout.mockRestore();
  });

  it('retries only once, and not for any other 401', async () => {
    const always = fakeApi({ answer: () => Response.json({ error: 'credential-required' }, { status: 401 }) });
    expect((await service(always).apiFetch(TOKEN, '/x')).status).toBe(401);
    expect(always.calls.filter((c) => c.url !== VERIFY)).toHaveLength(2);

    const other = fakeApi({ answer: () => Response.json({ error: 'nope' }, { status: 401 }) });
    expect((await service(other).apiFetch(TOKEN, '/x')).status).toBe(401);
    expect(other.verifyCalls()).toHaveLength(1);
  });

  it('throws a typed error when signed out, refused, or no credential can be had', async () => {
    const api = fakeApi({ issue: () => Response.json({ valid: false }) });
    await expect(service(api).apiFetch(null, '/x')).rejects.toMatchObject({ code: 'signed-out' });
    await expect(service(api).apiFetch(TOKEN, '/x')).rejects.toMatchObject({ code: 'rejected' });
    const down = fakeApi({ issue: () => { throw new TypeError('offline'); } });
    await expect(service(down).apiFetch(TOKEN, '/x')).rejects.toBeInstanceOf(ApiCredentialError);
    await expect(service(down).apiFetch(TOKEN, '/x')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('HTTP 429', () => {
  const tooMany = (retryAfter: string | null = '60') =>
    Response.json({ error: 'rate-limited' }, { status: 429, headers: retryAfter === null ? {} : { 'Retry-After': retryAfter } });

  it('reads Retry-After as seconds or a date, 60 when missing or unreadable, at most 600', () => {
    expect(retryAfterSeconds('30', NOW)).toBe(30);
    expect(retryAfterSeconds(new Date(NOW + 90_000).toUTCString(), NOW)).toBe(90);
    expect(retryAfterSeconds(null, NOW)).toBe(60);
    expect(retryAfterSeconds('soon', NOW)).toBe(60);
    expect(retryAfterSeconds('0', NOW)).toBe(60);
    expect(retryAfterSeconds('86400', NOW)).toBe(600);
  });

  it('groups paths the way the API counts them', () => {
    expect(rateLimitKind('/api/index/search?q=x')).toBe('index');
    expect(rateLimitKind('/api/index/courses/1/sessions')).toBe('index');
    expect(rateLimitKind('/api/share/shorten')).toBe('shorten');
    expect(rateLimitKind('/api/share/get?id=a')).toBe('share');
    expect(rateLimitKind('/api/share/meta?courseId=1')).toBe('share');
  });

  it('rejects with the wait, then holds the same kind back without sending until it has passed', async () => {
    let answers = 0;
    const api = fakeApi({ answer: (url) => { answers += 1; return url.includes('/api/index/') ? tooMany('30') : Response.json({ ok: true }); } });
    const creds = service(api);

    const first = await creds.apiFetch(TOKEN, '/api/index/search?q=a').catch((e: unknown) => e);
    expect(first).toBeInstanceOf(ApiRateLimitError);
    expect((first as ApiRateLimitError).retryAfterSeconds).toBe(30);

    now += 10_000;
    const held = await creds.apiFetch(TOKEN, '/api/index/terms').catch((e: unknown) => e);
    expect((held as ApiRateLimitError).retryAfterSeconds).toBe(20);
    expect(answers).toBe(1);

    // another kind is not held
    expect((await creds.apiFetch(TOKEN, '/api/share/get?id=a')).status).toBe(200);
    expect(answers).toBe(2);

    now += 20_000;
    await creds.apiFetch(TOKEN, '/api/index/terms').catch(() => undefined);
    expect(answers).toBe(3);
  });

  it('holds per account, and forgets the other accounts\' waits on retainOnly', async () => {
    const sent: string[] = [];
    const api = fakeApi({ answer: (_u, auth) => { sent.push(auth); return tooMany(); } });
    const creds = service(api);
    await expect(creds.apiFetch(TOKEN, '/api/share/shorten', { method: 'POST' })).rejects.toBeInstanceOf(ApiRateLimitError);
    await expect(creds.apiFetch(OTHER, '/api/share/shorten', { method: 'POST' })).rejects.toBeInstanceOf(ApiRateLimitError);
    expect(sent).toHaveLength(2);
    await expect(creds.apiFetch(TOKEN, '/api/share/shorten', { method: 'POST' })).rejects.toBeInstanceOf(ApiRateLimitError);
    expect(sent).toHaveLength(2);
    creds.retainOnly(OTHER);
    await expect(creds.apiFetch(TOKEN, '/api/share/shorten', { method: 'POST' })).rejects.toBeInstanceOf(ApiRateLimitError);
    expect(sent).toHaveLength(3);
  });
});
