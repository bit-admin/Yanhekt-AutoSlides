import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, finalizeApp } from '../app';
import { BODY_LIMITS } from '../lib/body';
import {
  MAX_REDIRECTS,
  TOKEN_CACHE_URL,
  allowedRedirect,
  fetchSignedMedia,
  getVideoToken,
  invalidateVideoToken,
  ForeignPlaylistEntry,
  isAllowedUpstream,
  mediaPath,
  parseSeconds,
  parseSessionId,
  readPlaylist,
  rewriteM3u8,
} from '../lib/recordedMedia';
import type { Env } from '../env';

const MAX_PLAYLIST_BYTES = BODY_LIMITS.playlist;
const ENV = { ASSETS: { fetch: async () => new Response('spa shell') } } as unknown as Env;
const app = finalizeApp(createApp());

/** One request through the whole app, with the given execution context. */
function send(url: string, ctx: ExecutionContext, init?: RequestInit): Promise<Response> {
  return Promise.resolve(app.request(url, init, ENV, ctx));
}

const TOKEN = '0123456789abcdef0123456789abcdef';
const BEARER = { headers: { Authorization: `Bearer ${TOKEN}` } };
const MEDIA_PATH = '/vod/2025/09/16/46531323/0/Video1/Video1.m3u8';
const MEDIA = `https://cvideo.yanhekt.cn${MEDIA_PATH}`;
const DIR = '/vod/2025/09/16/46531323/0/Video1';
/** The `/hls/` URL of a file in the test recording's folder. */
const hls = (file: string, query = '') => `https://web.test/hls${DIR}/${file}${query}`;

/** Map-backed stand-in for `caches.default` (workerd Cache API). */
function fakeCache() {
  const store = new Map<string, Response>();
  return {
    store,
    match: vi.fn(async (req: Request) => {
      const hit = store.get(req.url);
      return hit ? hit.clone() : undefined;
    }),
    put: vi.fn(async (req: Request, res: Response) => {
      store.set(req.url, res);
    }),
    delete: vi.fn(async (req: Request) => store.delete(req.url)),
  };
}

function fakeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    waitUntil: (p: Promise<unknown>) => {
      pending.push(p.catch(() => {}));
    },
    passThroughOnException: () => {},
  } as unknown as ExecutionContext & { pending: Promise<unknown>[] };
}

function tokenResponse(token: string): Response {
  return new Response(JSON.stringify({ code: 0, data: { token, now: 1000, expired_at: 1600 } }), {
    headers: { 'Content-Type': 'application/json' },
  });
}

let cache: ReturnType<typeof fakeCache>;
const fetchSpy = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  cache = fakeCache();
  fetchSpy.mockReset();
  vi.stubGlobal('caches', { default: cache });
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('methods', () => {
  it('is same-origin only and refuses anything but GET', async () => {
    const options = await send(hls('Video1.m3u8'), fakeCtx(), { method: 'OPTIONS' });
    expect(options.status).toBe(405);
    expect(options.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const post = await send(hls('Video1.m3u8'), fakeCtx(), { method: 'POST' });
    expect(post.status).toBe(405);
    const head = await send(hls('0001.ts'), fakeCtx(), { method: 'HEAD' });
    expect(head.status).toBe(405);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('path gate', () => {
  it('accepts plain recording paths only', () => {
    expect(mediaPath(MEDIA_PATH)).toBe(MEDIA_PATH);
    expect(mediaPath('/vod/2025/09/16/46531323/0/SubAudio/09_53_19_21.aac')).not.toBeNull();
    expect(mediaPath('/vod/a//b.ts')).toBeNull();
    expect(mediaPath('/vod/a/../b.ts')).toBeNull();
    expect(mediaPath('/vod/a/./b.ts')).toBeNull();
    expect(mediaPath('/vod/a%2Fb.ts')).toBeNull();
    expect(mediaPath('/vod/a%5Cb.ts')).toBeNull();
    expect(mediaPath('/vod/a\\b.ts')).toBeNull();
    expect(mediaPath('/vod/')).toBeNull();
    expect(mediaPath('/live/a.m3u8')).toBeNull();
    expect(mediaPath('/vodx/a.m3u8')).toBeNull();
    expect(mediaPath('/vod-lxx/2025/09/16/46531323/0/VGA/VGA.m3u8')).not.toBeNull();
    expect(mediaPath('/vod-yhkt/video/1/2025/09/16/example/VideoVga.m3u8')).not.toBeNull();
    expect(mediaPath('/vod-lxx/')).toBeNull();
    expect(mediaPath('/vod-/a.m3u8')).toBeNull();
    expect(mediaPath('/vod-LXX/a.m3u8')).toBeNull();
    expect(mediaPath('/vod-lxx/a/../b.ts')).toBeNull();
    expect(mediaPath('')).toBeNull();
  });

  it('answers a plain 404 before touching the cache or upstream', async () => {
    for (const url of [
      'https://web.test/hls/other/a.m3u8',
      'https://web.test/hls/vod/a%2F..%2F..%2Fb.ts',
      'https://web.test/hls/vod/a//b.ts',
      'https://web.test/hls/playlist.m3u8?u=' + encodeURIComponent(MEDIA),
      'https://web.test/hls/segment?u=' + encodeURIComponent('https://cvideo.yanhekt.cn/vod/a.ts'),
      'https://web.test/hls',
    ]) {
      const res = await send(url, fakeCtx());
      expect(res.status, url).toBe(404);
      expect(res.headers.get('Content-Type')).toContain('text/plain');
    }
    expect(cache.match).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('leaves paths outside /hls/ to the SPA', async () => {
    const old = await send(`https://web.test/playlist?u=${encodeURIComponent(MEDIA)}`, fakeCtx());
    expect(await old.text()).toBe('spa shell');
  });

  it('fetches the same path on the CDN and ignores unknown query keys', async () => {
    fetchSpy.mockResolvedValueOnce(tokenResponse('tok')).mockResolvedValueOnce(new Response('bytes', { status: 200 }));
    const res = await send(hls('0001.ts', '?u=https%3A%2F%2Fevil.example%2Fx&nocache=1&x=1'), fakeCtx());
    expect(res.status).toBe(200);
    const media = String(fetchSpy.mock.calls[1][0]);
    // Signed: a path hash folder goes in before the file name.
    expect(media).toMatch(new RegExp(`^https://cvideo\\.yanhekt\\.cn${DIR}/[0-9a-f]{32}/0001\\.ts\\?`));
    expect(media).not.toContain('evil');
    expect(media).not.toContain('x=1');
  });
});

describe('playlist route', () => {
  it('returns the playlist with relative child lines left as they are', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('tok'))
      .mockResolvedValueOnce(new Response('#EXTM3U\n#EXTINF:4,\n0001.ts\n', { status: 200 }));
    const res = await send(hls('Video1.m3u8'), fakeCtx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('mpegurl');
    expect(await res.text()).toBe('#EXTM3U\n#EXTINF:4,\n0001.ts\n');
    expect(String(fetchSpy.mock.calls[1][0])).toMatch(new RegExp(`^https://cvideo\\.yanhekt\\.cn${DIR}/[0-9a-f]{32}/Video1\\.m3u8\\?`));
  });

  it('passes an upstream 403 on and answers other failures with 502', async () => {
    fetchSpy.mockImplementation(async (url: string) =>
      url.startsWith('https://cbiz.yanhekt.cn/') ? tokenResponse('tok') : new Response('denied', { status: 403 })
    );
    const denied = await send(hls('Video1.m3u8', '?nocache=1'), fakeCtx());
    expect(denied.status).toBe(403);
    fetchSpy.mockImplementation(async (url: string) =>
      url.startsWith('https://cbiz.yanhekt.cn/') ? tokenResponse('tok') : new Response('gone', { status: 404 })
    );
    const missing = await send(hls('Video1.m3u8', '?nocache=1'), fakeCtx());
    expect(missing.status).toBe(502);
  });

  it('refuses a playlist that points at another host', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('tok'))
      .mockResolvedValueOnce(new Response('#EXTM3U\n#EXTINF:4,\nhttps://evil.example/0001.ts\n', { status: 200 }));
    const res = await send(hls('Video1.m3u8', '?nocache=1'), fakeCtx());
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('evil.example');
  });
});

describe('upstream hosts', () => {
  it('allows Yanhekt hosts only', () => {
    expect(isAllowedUpstream('https://cvideo.yanhekt.cn/x.ts')).toBe(true);
    expect(isAllowedUpstream('https://evil.example/x.ts')).toBe(false);
  });
});

describe('redirects', () => {
  const redirect = (location: string, status = 302) => new Response(null, { status, headers: { Location: location } });

  it('follows a relative or absolute hop that stays on Yanhekt', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('tok'))
      .mockResolvedValueOnce(redirect('/other/path/a.m3u8'))
      .mockResolvedValueOnce(redirect('https://cvideo2.yanhekt.cn/b.m3u8', 307))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    const res = await fetchSignedMedia(MEDIA, fakeCtx(), null);
    expect(res.status).toBe(200);
    const urls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(urls[2]).toBe('https://cvideo.yanhekt.cn/other/path/a.m3u8');
    expect(urls[3]).toBe('https://cvideo2.yanhekt.cn/b.m3u8');
    for (const call of fetchSpy.mock.calls.slice(1)) expect(call[1]).toMatchObject({ redirect: 'manual' });
  });

  it('refuses a hop to another host without requesting it', async () => {
    fetchSpy.mockResolvedValueOnce(tokenResponse('tok')).mockResolvedValueOnce(redirect('https://evil.example/x'));
    const res = await fetchSignedMedia(MEDIA, fakeCtx(), null);
    expect(res.status).toBe(502);
    expect(fetchSpy.mock.calls.map((c) => String(c[0])).some((u) => u.includes('evil.example'))).toBe(false);
  });

  it('refuses a downgrade to http and a lookalike host', () => {
    expect(allowedRedirect('https://cvideo.yanhekt.cn/a', 'http://cvideo.yanhekt.cn/b')).toBeNull();
    expect(allowedRedirect('https://cvideo.yanhekt.cn/a', 'https://yanhekt.cn.evil.example/b')).toBeNull();
    expect(allowedRedirect('https://cvideo.yanhekt.cn/a', null)).toBeNull();
    expect(allowedRedirect('https://cvideo.yanhekt.cn/a/b.m3u8', 'c.ts')).toBe('https://cvideo.yanhekt.cn/a/c.ts');
  });

  it('stops a loop after MAX_REDIRECTS hops', async () => {
    fetchSpy.mockImplementation(async (url: string) =>
      url.startsWith('https://cbiz.yanhekt.cn/') ? tokenResponse('tok') : redirect('https://cvideo.yanhekt.cn/loop'),
    );
    const res = await fetchSignedMedia(MEDIA, fakeCtx(), null);
    expect(res.status).toBe(502);
    const mediaCalls = fetchSpy.mock.calls.filter((c) => String(c[0]).startsWith('https://cvideo.'));
    expect(mediaCalls).toHaveLength(MAX_REDIRECTS + 1);
  });
});

describe('fetchSignedMedia', () => {
  it('re-mints the token and re-signs after a 403', async () => {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('tok1'))
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockResolvedValueOnce(tokenResponse('tok2'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    const ctx = fakeCtx();
    const res = await fetchSignedMedia(MEDIA, ctx, null);
    expect(res.status).toBe(200);
    const urls = fetchSpy.mock.calls.map((c) => c[0]);
    expect(urls[1]).toContain('Xvideo_Token=tok1');
    expect(urls[3]).toContain('Xvideo_Token=tok2');
    expect(cache.delete).toHaveBeenCalledTimes(1);
  });

  it('surfaces the final 403 after exhausting attempts', async () => {
    fetchSpy.mockImplementation(async (url: string) =>
      url.startsWith('https://cbiz.yanhekt.cn/') ? tokenResponse('tok') : new Response('denied', { status: 403 })
    );
    const res = await fetchSignedMedia(MEDIA, fakeCtx(), null);
    expect(res.status).toBe(403);
    const mediaCalls = fetchSpy.mock.calls.filter((c) => c[0].startsWith('https://cvideo.'));
    expect(mediaCalls).toHaveLength(3);
  });
});

describe('VOD cache', () => {
  it('&nocache=1 bypasses the segment cache on both read and write', async () => {
    fetchSpy.mockResolvedValueOnce(tokenResponse('tok')).mockResolvedValueOnce(new Response('bytes', { status: 200 }));
    const res = await send(hls('0001.ts', '?nocache=1'), fakeCtx());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('bytes');
    // The token cache is still consulted; the segment cache is not.
    const segmentMatches = cache.match.mock.calls.filter((c) => c[0].url.includes('/seg/'));
    expect(segmentMatches).toHaveLength(0);
    expect(cache.put.mock.calls.filter((c) => c[0].url.includes('/seg/'))).toHaveLength(0);
  });

  it('serves a cached segment without any upstream fetch', async () => {
    fetchSpy.mockResolvedValueOnce(tokenResponse('tok')).mockResolvedValueOnce(new Response('bytes', { status: 200 }));
    const ctx = fakeCtx();
    const first = await send(hls('0002.ts'), ctx);
    expect(await first.text()).toBe('bytes');
    await Promise.all(ctx.pending);
    fetchSpy.mockClear();
    const second = await send(hls('0002.ts'), fakeCtx());
    expect(second.status).toBe(200);
    expect(await second.text()).toBe('bytes');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('rewriteM3u8', () => {
  const base = `https://cvideo.yanhekt.cn${DIR}/Video1.m3u8`;

  it('leaves path-relative lines alone and points CDN addresses at /hls/, root-relative', () => {
    const out = rewriteM3u8(
      [
        '#EXTM3U',
        '#EXTINF:4,',
        '0001.ts',
        'sub/child.m3u8',
        `/vod/2025/09/16/46531323/0/VGA/VGA.m3u8`,
        `https://cvideo.yanhekt.cn${DIR}/0002.ts`,
        '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
        `#EXT-X-KEY:METHOD=AES-128,URI="https://cvideo.yanhekt.cn${DIR}/key.bin"`,
        '',
      ].join('\n'),
      base,
      false,
    );
    const lines = out.split('\n');
    expect(lines[2]).toBe('0001.ts');
    expect(lines[3]).toBe('sub/child.m3u8');
    expect(lines[4]).toBe('/hls/vod/2025/09/16/46531323/0/VGA/VGA.m3u8');
    expect(lines[5]).toBe(`/hls${DIR}/0002.ts`);
    expect(lines[6]).toBe('#EXT-X-KEY:METHOD=AES-128,URI="key.bin"');
    expect(lines[7]).toBe(`#EXT-X-KEY:METHOD=AES-128,URI="/hls${DIR}/key.bin"`);
    expect(out).not.toContain('https://');
  });

  it('propagates nocache into every child', () => {
    const out = rewriteM3u8(`#EXTM3U\n0001.ts\nhttps://cvideo.yanhekt.cn${DIR}/0002.ts\n0003.ts?v=1\n`, base, true);
    expect(out.split('\n').slice(1, 4)).toEqual([
      '0001.ts?nocache=1',
      `/hls${DIR}/0002.ts?nocache=1`,
      '0003.ts?v=1&nocache=1',
    ]);
  });

  it('refuses another host, a key on another host, and a path outside the recordings', () => {
    expect(() => rewriteM3u8('#EXTM3U\nhttps://evil.example/a.ts\n', base, false)).toThrow(ForeignPlaylistEntry);
    expect(() => rewriteM3u8('#EXT-X-KEY:METHOD=AES-128,URI="https://evil.example/k"\n', base, false)).toThrow(ForeignPlaylistEntry);
    expect(() => rewriteM3u8('#EXTM3U\n/other/a.ts\n', base, false)).toThrow(ForeignPlaylistEntry);
    expect(() => rewriteM3u8('#EXTM3U\n../../../../../../../../x.ts\n', base, false)).toThrow(ForeignPlaylistEntry);
  });
});

describe('watch progress', () => {
  /** Cold segment fetch: token mint, then the media itself. */
  function primeSegmentFetch(): void {
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('tok'))
      .mockResolvedValueOnce(new Response('bytes', { status: 200 }));
  }

  function progressCalls(): [string, RequestInit][] {
    return fetchSpy.mock.calls.filter(
      (c) => c[0] === 'https://cbiz.yanhekt.cn/v1/course/session/user/progress'
    ) as [string, RequestInit][];
  }

  it('accepts only integer session ids and playheads', () => {
    expect(parseSessionId('850201')).toBe('850201');
    expect(parseSessionId('83a116')).toBeNull();
    expect(parseSessionId('')).toBeNull();
    expect(parseSessionId(null)).toBeNull();
    expect(parseSeconds('3105')).toBe(3105);
    expect(parseSeconds('0')).toBeNull(); // the beginning is never worth reporting
    expect(parseSeconds('-5')).toBeNull();
    expect(parseSeconds('1e9')).toBeNull();
  });

  it('reports the playhead in the background, with the caller token as Bearer', async () => {
    primeSegmentFetch();
    const ctx = fakeCtx();
    const res = await send(hls('1.ts', '?sid=100001&p=3105'), ctx, BEARER);
    // The segment streams back without waiting on the heartbeat's response.
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('bytes');

    await Promise.all(ctx.pending);
    const [url, init] = progressCalls()[0];
    expect(url).toBe('https://cbiz.yanhekt.cn/v1/course/session/user/progress');
    expect(init.method).toBe('PUT');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(headers['Xclient-Signature']).toBe('72b77856f6df3f563ab6e658631cac3d');
    expect(JSON.parse(init.body as string)).toEqual({ session_id: '100001', seconds: 3105 });
  });

  it('reports nothing without sid, p and a login token, or with junk params', async () => {
    const cases: [string, RequestInit | undefined][] = [
      ['', BEARER],
      ['&sid=100002', BEARER],
      ['&p=3105', BEARER],
      ['&sid=abc&p=3105', BEARER],
      ['&sid=100002&p=-1', BEARER],
      ['&sid=100002&p=3105', undefined],
      ['&sid=100002&p=3105', { headers: { Authorization: 'Bearer not-a-token' } }],
      [`&sid=100002&p=3105&t=${TOKEN}`, undefined],
    ];
    for (const [query, init] of cases) {
      fetchSpy.mockReset();
      primeSegmentFetch();
      const ctx = fakeCtx();
      const res = await send(hls(`${query.length}.ts`, `?nocache=1${query}`), ctx, init);
      expect(res.status).toBe(200); // never fatal — a bad param just means no report
      await Promise.all(ctx.pending);
      expect(progressCalls()).toHaveLength(0);
    }
  });

  it('reports nothing for a segment the viewer never got', async () => {
    // Every media attempt 403s, so the re-mint ladder exhausts and the viewer
    // gets a 403 — the token mint itself must keep succeeding.
    fetchSpy.mockImplementation(async (url: string) =>
      url.startsWith('https://cbiz.yanhekt.cn/v1/auth')
        ? tokenResponse('tok')
        : new Response('denied', { status: 403 })
    );
    const ctx = fakeCtx();
    const res = await send(hls('gone.ts', '?sid=100006&p=60&nocache=1'), ctx, BEARER);
    expect(res.status).toBe(403);
    await Promise.all(ctx.pending);
    expect(progressCalls()).toHaveLength(0);
  });

  it('collapses the burst of fragment fetches hls.js issues at one playhead', async () => {
    for (let i = 0; i < 3; i++) {
      primeSegmentFetch();
      const ctx = fakeCtx();
      await send(hls('burst.ts', '?sid=100003&p=40&nocache=1'), ctx, BEARER);
      await Promise.all(ctx.pending);
    }
    expect(progressCalls()).toHaveLength(1);
  });

  it('keeps the shared segment cache key free of sid and p', async () => {
    primeSegmentFetch();
    const first = fakeCtx();
    await send(hls('shared.ts', '?sid=100004&p=20'), first, BEARER);
    await Promise.all(first.pending);
    fetchSpy.mockClear();

    // A different viewer at a different playhead must still hit the same entry.
    const second = fakeCtx();
    const res = await send(hls('shared.ts', '?sid=100005&p=980'), second, BEARER);
    expect(await res.text()).toBe('bytes');
    await Promise.all(second.pending);
    // Only the progress PUT went upstream — no token mint, no media fetch.
    expect(fetchSpy.mock.calls).toHaveLength(1);
    expect(progressCalls()).toHaveLength(1);
  });
});

describe('readPlaylist', () => {
  const chunked = (parts: number, size: number) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < parts; i++) controller.enqueue(new Uint8Array(size).fill(0x23));
          controller.close();
        },
      }),
      { status: 200 },
    );

  it('reads a playlist of ordinary size', async () => {
    expect(await readPlaylist(new Response('#EXTM3U\n0001.ts\n'))).toEqual({ status: 200, body: '#EXTM3U\n0001.ts\n' });
  });

  it('refuses a declared or streamed body over the limit, reading no further', async () => {
    const declared = new Response('x', { headers: { 'Content-Length': String(MAX_PLAYLIST_BYTES + 1) } });
    expect(await readPlaylist(declared)).toBeNull();
    expect(await readPlaylist(chunked(5, 1024 * 1024))).toBeNull();
  });

  it('answers a failed upstream with its status and never reads the error body', async () => {
    const res = new Response('a large error page', { status: 404 });
    expect(await readPlaylist(res)).toEqual({ status: 404, body: 'Upstream answered HTTP 404' });
  });
});

describe('a rejected video token', () => {
  it('mints a new one on the retry even while the old cache entry is still being deleted', async () => {
    // The cache delete never finishes during the retry: a read would still find tok1.
    cache.delete.mockImplementation(() => new Promise(() => {}));
    fetchSpy
      .mockResolvedValueOnce(tokenResponse('tok1'))
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockResolvedValueOnce(tokenResponse('tok2'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    const ctx = fakeCtx();
    // Seed the cache with tok1, as an earlier request would have.
    await cache.put(new Request(TOKEN_CACHE_URL), new Response(JSON.stringify({ token: 'tok1' })));
    fetchSpy.mockReset();
    fetchSpy
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockResolvedValueOnce(tokenResponse('tok2'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    const res = await fetchSignedMedia(MEDIA, ctx, null);
    expect(res.status).toBe(200);
    const urls = fetchSpy.mock.calls.map((c) => c[0]);
    expect(urls[0]).toContain('Xvideo_Token=tok1');
    expect(urls[2]).toContain('Xvideo_Token=tok2');
  });

  it('does not let a token minted before the rejection be cached after it', async () => {
    let releaseMint!: (r: Response) => void;
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => { releaseMint = resolve; }));
    const ctx = fakeCtx();
    const old = getVideoToken(ctx);
    await new Promise((resolve) => setTimeout(resolve, 0)); // the mint is now out
    invalidateVideoToken(ctx);
    releaseMint(tokenResponse('stale'));
    expect(await old).toBe('stale');
    await Promise.all(ctx.pending);
    expect(cache.store.has(TOKEN_CACHE_URL)).toBe(false);
  });
});
