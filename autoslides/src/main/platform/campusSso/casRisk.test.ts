import { describe, expect, it } from 'vitest';
import {
  buildFingerprint,
  ensureDeviceCookie,
  newDeviceCookieValue,
  riskFormFields,
  riskResponseToken,
  type RiskTransport,
} from './casRisk';

// Expected hashes computed independently (SHA-256 of the page's JSON-printed values).
const FONTS = 'cc25f8859058d38e23ed9d3a84635f7ffb662b17a7b5cd28c1c3a6becb6e5efb';
const FINGERPRINT = 'ab5714ef31defd872ce79672953f5e802c2bb09ef4d2feb756e08f9439ffc28e';

function transport(answer: () => Promise<unknown>, cookies: Record<string, string> = {}) {
  const posts: Array<{ url: string; body: unknown }> = [];
  const set: Array<{ name: string; value: string; expiresAt: number }> = [];
  const t: RiskTransport = {
    userAgent: 'fixture-agent',
    cookieValue: name => cookies[name] ?? '',
    setCookie: (name, value, expiresAt) => {
      set.push({ name, value, expiresAt });
      cookies[name] = value;
    },
    postJson: async (url, body) => {
      posts.push({ url, body });
      return answer();
    },
  };
  return { t, posts, set };
}

const ustc = { riskSystem: 'USTC', targetSystem: '', siteId: '' };
const encrypt = (plaintext: string) => `enc(${plaintext})`;

describe('USTC risk fingerprint', () => {
  it("hashes the page's printed values", () => {
    const fp = buildFingerprint('device-value', 'agent', 'group');
    expect(fp).toEqual({
      fonts: FONTS,
      deviceMemory: 'b17ef6d19c7a5b1ee83b907c595526dcb1eb06db8227d650d5dda0a9f4ce8cd9',
      hardwareConcurrency: '4a44dc15364204a80fe80e9039455cc1608281820fe2b24f1e5233ade6af1dd5',
      localgroupId: 'group',
      timezone: '"Asia/Shanghai"',
      cpuClass: 'ba8579a39205df666fde37d74d28c92c7c4e60abf4128c179e1770117abea1b3',
      platform: '"MacIntel"',
      language: '"zh-CN"',
      screenResolution: '[956,1470]',
      fingerprint: FINGERPRINT,
      cookieValue: 'device-value',
      userAgent: 'agent',
      platformAuthenticator: 'support',
    });
    expect(newDeviceCookieValue(1_700_000_000_000)).toBe('bc99b4bf100ad96cc4db80d1f6b724f9d17d0a1c19f011d908ee810fffda7484');
  });

  it('reads the token at the top or under data', () => {
    expect(riskResponseToken({ responsetoken: 'a' })).toBe('a');
    expect(riskResponseToken({ data: { responsetoken: 'b' } })).toBe('b');
    expect(riskResponseToken({ code: 500 })).toBe('');
    expect(riskResponseToken(null)).toBe('');
  });

  it('keeps an existing device cookie and makes a durable one when missing', () => {
    const kept = transport(async () => ({}), { device: 'old' });
    expect(ensureDeviceCookie(kept.t)).toBe('old');
    expect(kept.set).toEqual([]);
    const made = transport(async () => ({}));
    const value = ensureDeviceCookie(made.t, 1_000);
    expect(made.set).toEqual([{ name: 'device', value, expiresAt: 1_000 + 180 * 24 * 60 * 60 * 1000 }]);
  });

  it("adds the engine's token and page fields when the page uses the engine", async () => {
    const { t, posts } = transport(async () => ({ data: { responsetoken: 'tok' } }), { riskSystemGroupId: 'g1' });
    const fields = await riskFormFields(ustc, encrypt, t);
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('https://sso.bit.edu.cn/ustc-rba-front/fp');
    expect(posts[0].body).toMatchObject({ localgroupId: 'g1', userAgent: 'fixture-agent', fingerprint: FINGERPRINT });
    expect(fields).toEqual({
      captcha_payload: 'enc({})',
      risk_payload: 'enc({"token":"tok","groupId":"g1"})',
      targetSystem: 'sso',
      siteId: 'sourceId',
      riskEngine: 'true',
    });
  });

  it('says error, as the page does, when the engine fails, and never fails the form', async () => {
    for (const answer of [async () => { throw new Error('down'); }, async () => ({ code: 500 })]) {
      const fields = await riskFormFields({ riskSystem: 'ustc', targetSystem: 't', siteId: 's' }, encrypt, transport(answer).t);
      expect(fields).toMatchObject({ risk_payload: 'enc({"error":true})', targetSystem: 't', siteId: 's', riskEngine: 'true' });
    }
  });

  it('sends the no-engine answer without a request when not asked to fingerprint', async () => {
    expect(await riskFormFields(ustc, encrypt)).toEqual({
      captcha_payload: 'enc({})',
      risk_payload: 'enc({"error":true})',
      targetSystem: 'sso',
      siteId: 'sourceId',
      riskEngine: 'true',
    });
  });

  it('sends only the empty captcha payload without the engine', async () => {
    const { t, posts } = transport(async () => ({}));
    expect(await riskFormFields({ riskSystem: '', targetSystem: '', siteId: '' }, encrypt, t)).toEqual({ captcha_payload: 'enc({})' });
    expect(posts).toEqual([]);
  });
});
