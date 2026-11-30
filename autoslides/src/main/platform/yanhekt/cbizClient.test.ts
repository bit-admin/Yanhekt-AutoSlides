import { describe, expect, it, vi } from 'vitest';

vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { CbizClient, type CbizCall } from './cbizClient';

function client(preferAnonymous = false) {
  const send = vi.fn(async (config: { headers: Record<string, string>; validateStatus: (s: number) => boolean }) => ({
    status: 200,
    data: { code: 0 },
    config,
  }));
  const observe = vi.fn();
  const c = new CbizClient({ send } as never, () => preferAnonymous);
  c.setCatalogSink({ observe });
  const sent = async (call: Partial<CbizCall>) => {
    await c.call({ method: 'GET', path: '/v1/x', token: 'tok', auth: 'bearer', ...call });
    return send.mock.calls.at(-1)![0] as unknown as {
      url: string; headers: Record<string, string>; validateStatus: (s: number) => boolean; timeout: number;
    };
  };
  return { sent, observe };
}

describe('CbizClient', () => {
  it('sends the Bearer by policy', async () => {
    const { sent } = client();
    expect((await sent({ auth: 'bearer' })).headers.Authorization).toBe('Bearer tok');
    expect((await sent({ auth: 'anonymous-ok' })).headers.Authorization).toBe('Bearer tok');
    expect((await sent({ auth: 'never' })).headers.Authorization).toBeUndefined();
    expect((await sent({ auth: 'bearer', token: '' })).headers.Authorization).toBeUndefined();
    const anon = client(true);
    expect((await anon.sent({ auth: 'anonymous-ok' })).headers.Authorization).toBeUndefined();
    expect((await anon.sent({ auth: 'bearer' })).headers.Authorization).toBe('Bearer tok');
  });

  it('signs web-client calls and keeps plain calls as they were', async () => {
    const { sent } = client();
    const web = await sent({});
    expect(web.url).toBe('https://cbiz.yanhekt.cn/v1/x');
    expect(web.headers['Xclient-Signature']).toBeTruthy();
    expect(web.headers['Content-Type']).toBeUndefined();
    expect(web.validateStatus(404)).toBe(true);
    expect(web.validateStatus(502)).toBe(false);
    expect(web.timeout).toBe(10000);

    const plain = await sent({ headers: 'plain', timeoutMs: 15000 });
    expect(plain.headers['Xclient-Signature']).toBeUndefined();
    expect(plain.headers['Content-Type']).toBe('application/json');
    expect(plain.validateStatus(502)).toBe(true);
    expect(plain.timeout).toBe(15000);
    const upload = await sent({ method: 'POST', headers: 'plain', form: new FormData() });
    expect(upload.headers['Content-Type']).toBeUndefined();
  });

  it('hands only web-client GETs that allow it to the catalog', async () => {
    const { sent, observe } = client();
    await sent({});
    await sent({ catalog: false });
    await sent({ method: 'PUT', json: { a: 1 } });
    await sent({ headers: 'plain' });
    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith('https://cbiz.yanhekt.cn/v1/x', { code: 0 });
  });
});
