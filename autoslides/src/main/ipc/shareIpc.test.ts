import { promises as fs } from 'node:fs';
import { API_ORIGIN, SHARE_ORIGIN } from '@common/serviceUrls';
import os from 'node:os';
import path from 'node:path';
import { AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpFetch } from '@main/infra/http';
import { defaultConfig } from '@main/platform/config/defaults';
import { IntranetApiTransport } from '@main/platform/intranetApiTransport';
import { ApiCredentialService } from '@main/platform/apiCredential';
import { ShareService } from '@main/platform/shareService';
import { buildShareUrl, encodeSharePayload, type SharePayload } from '@common/shareLink';
import { cloudNotes } from '../../preload/notes';
import { registerShareIpcHandlers } from './shareIpc';
import type { IpcServices } from './types';
import { hideKey } from '@main/platform/courseIndex/clientKey';

const handlers = vi.hoisted(() => new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { getName: () => 'AutoSlides', getVersion: () => '0.0.0', isPackaged: true },
  ipcMain: { handle: (name: string, handler: (event: unknown, ...args: unknown[]) => Promise<unknown>) => handlers.set(name, handler) },
  ipcRenderer: {
    invoke: async (name: string, ...args: unknown[]) => {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`Unregistered IPC channel: ${name}`);
      return handler(undefined, ...args);
    },
  },
}));
vi.mock('@main/infra/http', () => ({ httpFetch: vi.fn() }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('@main/infra/sharpService', () => ({ sharpService: { isAvailable: () => false } }));

const shareOrigin = SHARE_ORIGIN;
const uploaded = { host: 'https://coss.yanhekt.cn', path: '/images/2026/1/abcdef0123456789abcdef0123456789.png' };
const imageUrl = `${uploaded.host}${uploaded.path}`;
const courseMeta = { courseTitle: '合成课程', sessionTitle: '合成课时' };
const otherHash = '0123456789abcdef0123456789abcdef';
const otherUrl = `https://coss.yanhekt.cn/images/2025/12/${otherHash}.jpg`;
const payload: SharePayload = {
  v: 4, c: '1', s: '2', p: '2026/1', h: ['abcdef0123456789abcdef0123456789', otherHash],
  o: { 1: '2025/12' }, e: { 1: 'jpg' }, t: '0:4,1:6,0:7',
};
const fetchMock = vi.mocked(httpFetch);
const answer = <T>(data: T, status = 200) => ({
  status, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() }, data,
});

let outputDirectory: string;

function setup(token: string | null = 'fixture-token') {
  const transport = new IntranetApiTransport();
  const send = vi.spyOn(transport, 'send').mockResolvedValue(answer({ code: 0, data: uploaded }));
  // The real credential service, over the mocked httpFetch.
  const shareService = new ShareService({
    getAuthToken: () => token,
    getConfig: () => ({ ...defaultConfig, outputDirectory }),
  }, transport, new ApiCredentialService());
  registerShareIpcHandlers({ shareService } as IpcServices);
  return send;
}

const CREDENTIAL = 'v1.a1.payload.signature';

/** API answers: verify-token issues CREDENTIAL; other paths answer from `routes`. */
function answerApi(routes: Record<string, () => Response>) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
    if (url === `${API_ORIGIN}/api/verify-token`) {
      return Response.json({ valid: true, credential: CREDENTIAL, expiresAt: Math.floor(Date.now() / 1000) + 21600 });
    }
    const path = url.slice(API_ORIGIN.length).split('?')[0];
    const route = routes[path];
    if (!route) throw new Error(`unexpected request ${url}`);
    return route();
  });
}

/** [url, headers] of every request, header names lower-cased. */
function sent(): Array<[string, Record<string, string>]> {
  return fetchMock.mock.calls.map(([url, init]) => [
    String(url),
    Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
  ]);
}

beforeEach(() => {
  handlers.clear();
  fetchMock.mockReset();
  vi.stubGlobal('__AUTOSLIDES_CK__', hideKey('fake-client-key'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterEach(async () => {
  if (!outputDirectory) return;
  await fs.rm(outputDirectory, { recursive: true, force: true });
  outputDirectory = '';
});

describe('Share through the cloudNotes bridge', () => {
  it('exposes and registers only the Share operations', () => {
    setup();
    const methods = [
      'discardCloneStage', 'downloadImageToFolder', 'exportFolderStatus', 'prepareCloneStage',
      'publishCloneStage', 'resolveShareLink', 'shortenShareUrl', 'uploadImage', 'uploadImageFromPath',
    ];
    expect(Object.keys(cloudNotes).sort()).toEqual(methods);
    expect([...handlers.keys()].sort()).toEqual(methods.map((name) => `cloudNotes:${name}`));
  });

  it('uploads bytes and local images via authenticated MinIO multipart', async () => {
    const send = setup();
    const bytes = Uint8Array.of(0, 255, 1);
    outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'autoslides-share-'));
    const localImage = path.join(outputDirectory, 'Slide_002.JPG');
    await fs.writeFile(localImage, bytes);

    const expected = { ok: true, data: { url: imageUrl } };
    await expect(cloudNotes.uploadImage(bytes.buffer, 'Slide_001.png', 'image/png')).resolves.toEqual(expected);
    await expect(cloudNotes.uploadImageFromPath(localImage)).resolves.toEqual(expected);
    expect(send).toHaveBeenCalledTimes(2);
    for (const [i, [request]] of send.mock.calls.entries()) {
      expect(request).toMatchObject({
        method: 'POST', url: 'https://cbiz.yanhekt.cn/v1/minio/upload', timeout: 120_000,
        headers: { Authorization: 'Bearer fixture-token', 'Xdomain-Client': 'web_user' },
      });
      expect(request.headers).not.toHaveProperty('Content-Type');
      const form = request.data as FormData;
      expect(form.get('bucket')).toBe('notes');
      const file = form.get('file') as File;
      expect(file.name).toBe(i === 0 ? 'Slide_001.png' : 'Slide_002.JPG');
      expect(file.type).toBe(i === 0 ? 'image/png' : 'image/jpeg');
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    }
  });

  it('returns the existing not-signed-in result without uploading', async () => {
    const send = setup(null);
    await expect(cloudNotes.uploadImage(new ArrayBuffer(1), 'Slide_001.png', 'image/png'))
      .resolves.toEqual({ ok: false, error: 'not-signed-in' });
    expect(send).not.toHaveBeenCalled();
  });

  it('shortens through the API with the credential, and builds the link on the share host from the id', async () => {
    setup();
    answerApi({ '/api/share/shorten': () => Response.json({ id: 'Test123', url: 'https://elsewhere.test/v1/s/Test123' }) });
    await expect(cloudNotes.shortenShareUrl('fixture-fragment'))
      .resolves.toEqual({ ok: true, data: { url: `${shareOrigin}/v1/s/Test123` } });

    const [verify, shorten] = sent();
    // The Yanhekt token goes only to verify-token, as its Bearer.
    expect(verify[0]).toBe(`${API_ORIGIN}/api/verify-token`);
    expect(verify[1]).toMatchObject({ authorization: 'Bearer fixture-token', 'x-client-key': 'fake-client-key', 'user-agent': expect.stringMatching(/^AutoSlides\/0\.0\.0 /) });
    expect(shorten[0]).toBe(`${API_ORIGIN}/api/share/shorten`);
    expect(shorten[1]).toMatchObject({
      authorization: `Bearer ${CREDENTIAL}`, 'x-client-key': 'fake-client-key',
      'content-type': 'application/json', 'user-agent': expect.stringMatching(/^AutoSlides\/0\.0\.0 /),
    });
    expect(fetchMock.mock.calls[1][1]?.body).toBe(JSON.stringify({ fragment: 'fixture-fragment' }));
    expect(JSON.stringify(sent().slice(1))).not.toContain('fixture-token');
  });

  it('answers rate-limited when the API asks to wait (HTTP 429), and sends nothing more of that kind meanwhile', async () => {
    setup();
    answerApi({
      '/api/share/get': () => Response.json({ error: 'rate-limited' }, { status: 429, headers: { 'Retry-After': '60' } }),
    });
    await expect(cloudNotes.resolveShareLink(`${shareOrigin}/v1/s/Test123`))
      .resolves.toEqual({ ok: false, error: 'rate-limited' });
    const before = fetchMock.mock.calls.length;
    await expect(cloudNotes.resolveShareLink(`${shareOrigin}/v1/s/Other45`))
      .resolves.toEqual({ ok: false, error: 'rate-limited' });
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it('answers account-blocked when AutoSlides blocked the account, at sign-in or since', async () => {
    setup();
    fetchMock.mockImplementation(async () => Response.json({ valid: false, blocked: true }));
    await expect(cloudNotes.resolveShareLink(`${shareOrigin}/v1/s/Test123`))
      .resolves.toEqual({ ok: false, error: 'account-blocked' });
    await expect(cloudNotes.shortenShareUrl('fixture-fragment'))
      .resolves.toEqual({ ok: false, error: 'account-blocked' });
  });

  it('answers not-signed-in for a short link while signed out, without a request', async () => {
    setup(null);
    await expect(cloudNotes.resolveShareLink(`${shareOrigin}/v1/s/Test123`))
      .resolves.toEqual({ ok: false, error: 'not-signed-in' });
    await expect(cloudNotes.shortenShareUrl('fixture-fragment'))
      .resolves.toEqual({ ok: false, error: 'not-signed-in' });
    await expect(cloudNotes.resolveShareLink(buildShareUrl(payload)))
      .resolves.toEqual({ ok: false, error: 'not-signed-in' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reuses short-link metadata, builds every image URL without asking COSS and restores the timeline', async () => {
    const send = setup();
    answerApi({ '/api/share/get': () => Response.json({ fragment: encodeSharePayload(payload), meta: courseMeta }) });

    const result = await cloudNotes.resolveShareLink(`${shareOrigin}/v1/s/Test123`);
    expect(result).toMatchObject({
      ok: true,
      data: {
        title: 'c1s2 · 合成课程 · 合成课时', identity: { courseId: '1', sessionId: '2' },
        urls: [imageUrl, otherUrl], lectureMeta: courseMeta,
        timeline: {
          kind: 'recorded',
          events: [
            { changeAt: 4, initialFile: 'Slide_001.png' },
            { changeAt: 10, initialFile: 'Slide_002.png' },
            { changeAt: 17, initialFile: 'Slide_001.png' },
          ],
        },
      },
    });
    expect(sent().map(([url]) => url)).toEqual([`${API_ORIGIN}/api/verify-token`, `${API_ORIGIN}/api/share/get?id=Test123`]);
    expect(sent()[1][1]).toMatchObject({ authorization: `Bearer ${CREDENTIAL}` });
    expect(result).toMatchObject({ ok: true, data: { sourceLink: { shortUrl: `${shareOrigin}/v1/s/Test123` } } });
    expect(send).not.toHaveBeenCalled();
  });

  it('declines a link that names no session or live lecture, without a request', async () => {
    const send = setup(null);
    const images: SharePayload = { v: 4, p: payload.p, h: payload.h };
    for (const link of [buildShareUrl(images), buildShareUrl({ ...images, c: '1' })]) {
      await expect(cloudNotes.resolveShareLink(link))
        .resolves.toEqual({ ok: false, error: 'share-link-no-lecture' });
    }
    expect(send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('looks up long-link metadata for a link without a timeline', async () => {
    setup();
    const imagesOnly = buildShareUrl({ ...payload, t: undefined });
    answerApi({ '/api/share/meta': () => Response.json({ meta: courseMeta }) });
    await expect(cloudNotes.resolveShareLink(imagesOnly)).resolves.toMatchObject({
      ok: true, data: { title: 'c1s2 · 合成课程 · 合成课时', lectureMeta: courseMeta, timeline: null },
    });
    expect(sent()[1][0]).toBe(`${API_ORIGIN}/api/share/meta?courseId=1&sessionId=2`);
    expect(sent()[1][1]).toMatchObject({ authorization: `Bearer ${CREDENTIAL}` });
  });

  it('builds a clone in a hidden stage and publishes it under the lecture folder name', async () => {
    const sendSpy = setup();
    outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'autoslides-share-'));
    const identity = { courseId: '1', sessionId: '2' };
    const folderName = 'slides_Example__c1s2';
    const dir = path.join(outputDirectory, folderName);
    await expect(cloudNotes.exportFolderStatus('Example', identity))
      .resolves.toEqual({ ok: true, data: { exists: false, dir, folderName } });

    const stage = await cloudNotes.prepareCloneStage();
    if (!stage.ok) throw new Error('stage');
    expect(stage.data.folderName.startsWith('.')).toBe(true);
    const bytes = Uint8Array.of(137, 80, 78, 71);
    sendSpy.mockResolvedValueOnce(answer(bytes.buffer));
    await expect(cloudNotes.downloadImageToFolder(imageUrl, stage.data.dir, 'Slide_001.png'))
      .resolves.toEqual({ ok: true, data: undefined });
    await expect(cloudNotes.publishCloneStage(stage.data.dir, 'Example', 'fresh', identity))
      .resolves.toEqual({ ok: true, data: { exists: true, dir, folderName } });
    await expect(fs.readFile(path.join(dir, 'Slide_001.png'))).resolves.toEqual(Buffer.from(bytes));
    await expect(fs.access(stage.data.dir)).rejects.toThrow();
    expect(sendSpy).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'GET', url: imageUrl, responseType: 'arraybuffer' }));
    expect(fetchMock).not.toHaveBeenCalled();

    // The name is taken now: fresh refuses, create keeps both.
    const second = await cloudNotes.prepareCloneStage();
    if (!second.ok) throw new Error('stage');
    await expect(cloudNotes.publishCloneStage(second.data.dir, 'Example', 'fresh', identity))
      .resolves.toMatchObject({ ok: false, error: 'clone-target-exists' });
    await expect(cloudNotes.publishCloneStage(second.data.dir, 'Example', 'create', identity))
      .resolves.toEqual({ ok: true, data: { exists: true, dir: `${dir} (2)`, folderName: `${folderName} (2)` } });
  });

  it('refuses to publish or discard anything but a clone stage', async () => {
    setup();
    outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'autoslides-share-'));
    const real = path.join(outputDirectory, 'slides_Keep__c1s2');
    await fs.mkdir(real);
    await expect(cloudNotes.discardCloneStage(real)).resolves.toMatchObject({ ok: false, error: 'invalid-clone-stage' });
    await expect(cloudNotes.publishCloneStage(real, 'Other', 'fresh')).resolves.toMatchObject({ ok: false });
    await expect(fs.access(real)).resolves.toBeUndefined();
  });
});
