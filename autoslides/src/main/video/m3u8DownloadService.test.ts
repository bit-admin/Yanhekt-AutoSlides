import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { createIntranetAxios } from '@main/infra/intranetTransport';
import { M3u8DownloadService, type DownloadProgress, type HlsRequestSigner } from './m3u8DownloadService';

vi.mock('child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawn: vi.fn(),
}));
vi.mock('@main/infra/intranetTransport', () => ({ createIntranetAxios: vi.fn() }));
vi.mock('@main/infra/copyrightNoticeFile', () => ({ ensureCopyrightNotice: vi.fn() }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

beforeEach(() => vi.clearAllMocks());

/** `packets` whole MPEG-TS packets. */
const tsSegment = (packets: number): Buffer => {
  const data = Buffer.alloc(packets * 188, 1);
  for (let i = 0; i < packets; i++) data[i * 188] = 0x47;
  return data;
};

it('starts processing at zero after all HLS segments have been downloaded', async () => {
  const outputDirectory = await mkdtemp(path.join(tmpdir(), 'hls-progress-'));
  try {
    const name = 'test-recording';
    // Seed one resumed segment so neither a real media server nor FFmpeg is needed.
    await mkdir(path.join(outputDirectory, name));
    await writeFile(path.join(outputDirectory, name, '0.ts'), tsSegment(2));
    const get = vi.fn().mockResolvedValue({
      status: 200,
      data: '#EXTM3U\n#EXTINF:4.0,\nsegment.ts\n#EXT-X-ENDLIST\n',
      request: {},
    });
    vi.mocked(createIntranetAxios).mockReturnValue({ instance: { get } as never, destroy: vi.fn() });
    const ffmpeg = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
    vi.mocked(spawn).mockReturnValue(ffmpeg as never);
    const service = new M3u8DownloadService(
      { getFfmpegPath: () => 'mock-ffmpeg' } as never,
      { getConfig: () => ({ outputDirectory, downloadMaxWorkers: 1, downloadNumRetries: 0 }) } as never,
      {} as never,
      {} as never,
    );
    const signer: HlsRequestSigner = {
      prepare: async () => {}, playlistUrl: url => url, sign: async url => url, headers: () => ({}), dispose: () => {},
    };
    const progress = vi.fn<(update: DownloadProgress) => void>();
    const download = service.startSignedDownload('test', 'https://media.example.test/playlist.m3u8', name, progress, signer, { isIntranetMode: false });
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
    ffmpeg.emit('close', 0, null);
    await expect(download).resolves.toBe(path.join(outputDirectory, `${name}.mp4`));
    expect(progress.mock.calls.slice(0, 2)).toEqual([
      [{ current: 1, total: 1, phase: 0 }],
      [{ current: 0, total: 100, phase: 1 }],
    ]);
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});

it('fetches a fresh video token when segments are refused with an expired one, once for all of them', async () => {
  const outputDirectory = await mkdtemp(path.join(tmpdir(), 'hls-token-'));
  try {
    const name = 'test-recording';
    const segmentUrls: string[] = [];
    const sentHeaders: Record<string, string>[] = [];
    const get = vi.fn(async (url: string, config: { headers: Record<string, string> }) => {
      sentHeaders.push({ ...config.headers });
      if (!url.includes('segment')) {
        return { status: 200, data: '#EXTM3U\n#EXTINF:4.0,\nsegment0.ts\n#EXTINF:4.0,\nsegment1.ts\n#EXT-X-ENDLIST\n', request: {} };
      }
      segmentUrls.push(url);
      return url.includes('Xvideo_Token=expired-token&')
        ? { status: 403, data: { destroy: vi.fn() } }
        : { status: 200, data: Readable.from(['segment']) };
    });
    vi.mocked(createIntranetAxios).mockReturnValue({ instance: { get } as never, destroy: vi.fn() });
    const ffmpeg = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
    vi.mocked(spawn).mockReturnValue(ffmpeg as never);
    const getVideoToken = vi.fn().mockResolvedValueOnce('expired-token').mockResolvedValue('fresh-token');
    const service = new M3u8DownloadService(
      { getFfmpegPath: () => 'mock-ffmpeg' } as never,
      {
        getConfig: () => ({ outputDirectory, downloadMaxWorkers: 2, downloadNumRetries: 2 }),
        getVideoTokenRefreshSeconds: () => 300,
        getPreferAnonymousApiRequests: () => false,
      } as never,
      {} as never,
      { getVideoToken } as never,
    );
    const download = service.startDownload('test', 'https://cvideo.example.test/playlist.m3u8', name, vi.fn(), 'login-token', { isIntranetMode: false });
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
    ffmpeg.emit('close', 0, null);
    await expect(download).resolves.toBe(path.join(outputDirectory, `${name}.mp4`));

    expect(getVideoToken).toHaveBeenCalledTimes(2);
    const fresh = segmentUrls.filter(url => url.includes('Xvideo_Token=fresh-token&'));
    expect(fresh).toHaveLength(2);
    expect(segmentUrls).toHaveLength(4);

    // The login token is for the video token request; the CDN never sees it,
    // with "prefer anonymous" off as here or on.
    expect(getVideoToken).toHaveBeenCalledWith('login-token');
    expect(sentHeaders).toHaveLength(5);
    for (const headers of sentHeaders) {
      expect(Object.keys(headers).map(name => name.toLowerCase())).not.toContain('authorization');
      expect(JSON.stringify(headers)).not.toContain('login-token');
    }
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});

it('resumes whole segments and fetches again the ones an interrupted run cut off', async () => {
  const outputDirectory = await mkdtemp(path.join(tmpdir(), 'hls-resume-'));
  try {
    const name = 'test-recording';
    const workDir = path.join(outputDirectory, name);
    await mkdir(workDir);
    const whole = tsSegment(4);
    const zeroTail = tsSegment(4);
    zeroTail.fill(0, 188);
    await writeFile(path.join(workDir, '0.ts'), whole);
    await writeFile(path.join(workDir, '1.ts'), whole.subarray(0, 500));
    await writeFile(path.join(workDir, '2.ts'), '');
    await writeFile(path.join(workDir, '3.ts'), zeroTail);

    const requested: string[] = [];
    const bodies: PassThrough[] = [];
    const get = vi.fn(async (url: string) => {
      if (url.endsWith('.m3u8')) {
        const lines = [0, 1, 2, 3, 4].map(i => `#EXTINF:4.0,\nsegment${i}.ts\n`).join('');
        return { status: 200, data: `#EXTM3U\n${lines}#EXT-X-ENDLIST\n`, request: {} };
      }
      requested.push(url.slice(url.lastIndexOf('/') + 1));
      const body = new PassThrough();
      bodies.push(body);
      return { status: 200, data: body };
    });
    vi.mocked(createIntranetAxios).mockReturnValue({ instance: { get } as never, destroy: vi.fn() });
    const ffmpeg = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
    vi.mocked(spawn).mockReturnValue(ffmpeg as never);
    const service = new M3u8DownloadService(
      { getFfmpegPath: () => 'mock-ffmpeg' } as never,
      { getConfig: () => ({ outputDirectory, downloadMaxWorkers: 5, downloadNumRetries: 0 }) } as never,
      {} as never,
      {} as never,
    );
    const signer: HlsRequestSigner = {
      prepare: async () => {}, playlistUrl: url => url, sign: async url => url, headers: () => ({}), dispose: () => {},
    };
    const progress = vi.fn<(update: DownloadProgress) => void>();
    const download = service.startSignedDownload('test', 'https://media.example.test/playlist.m3u8', name, progress, signer, { isIntranetMode: false });

    await vi.waitFor(() => expect(bodies).toHaveLength(4));
    expect([...requested].sort()).toEqual(['segment1.ts', 'segment2.ts', 'segment3.ts', 'segment4.ts']);

    // Half a body has arrived: a new segment has no file yet.
    for (const body of bodies) body.write(whole.subarray(0, 300));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(await readdir(workDir)).not.toContain('4.ts');

    for (const body of bodies) body.end(whole.subarray(300));
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
    for (let i = 0; i < 5; i++) {
      expect((await readFile(path.join(workDir, `${i}.ts`))).equals(whole)).toBe(true);
    }
    expect(progress.mock.calls.map(([update]) => update).filter(update => update.phase === 0).map(update => update.current))
      .toEqual([1, 2, 3, 4, 5]);
    ffmpeg.emit('close', 0, null);
    await download;
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});

it('removes the video of a cut-off merge on the next run or on cleanup, never a whole one', async () => {
  const outputDirectory = await mkdtemp(path.join(tmpdir(), 'hls-merge-'));
  try {
    const name = 'test-recording';
    const video = path.join(outputDirectory, `${name}.mp4`);
    const list = path.join(outputDirectory, `${name}.concat`);
    const put = async (file: string, seconds: number): Promise<void> => {
      await writeFile(file, 'x');
      await utimes(file, seconds, seconds);
    };
    const service = new M3u8DownloadService(
      {} as never,
      { getConfig: () => ({ outputDirectory, downloadMaxWorkers: 1, downloadNumRetries: 0 }) } as never,
      {} as never,
      {} as never,
    );
    const signer: HlsRequestSigner = {
      prepare: async () => { throw new Error('offline'); }, playlistUrl: url => url, sign: async url => url, headers: () => ({}), dispose: () => {},
    };
    const run = () => service.startSignedDownload('test', 'https://media.example.test/playlist.m3u8', name, vi.fn(), signer, { isIntranetMode: false });

    // A run that stops before its own merge must not leave the broken video behind.
    await put(list, 1000);
    await put(video, 2000);
    await expect(run()).rejects.toThrow('offline');
    expect(await readdir(outputDirectory)).not.toContain(`${name}.mp4`);

    await put(video, 2000);
    service.cleanupTempFiles(name);
    expect(await readdir(outputDirectory)).toEqual([]);

    // An earlier download's video is older than the list of the run after it.
    await put(video, 1000);
    await put(list, 2000);
    await expect(run()).rejects.toThrow('offline');
    service.cleanupTempFiles(name);
    expect(await readdir(outputDirectory)).toEqual([`${name}.mp4`]);
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});

it('fails a merge FFmpeg did not finish or that was cancelled, and keeps the segments for a retry', async () => {
  const outputDirectory = await mkdtemp(path.join(tmpdir(), 'hls-ffmpeg-'));
  try {
    const name = 'test-recording';
    const video = path.join(outputDirectory, `${name}.mp4`);
    await mkdir(path.join(outputDirectory, name));
    await writeFile(path.join(outputDirectory, name, '0.ts'), tsSegment(2));
    const get = vi.fn().mockResolvedValue({ status: 200, data: '#EXTM3U\n#EXTINF:4.0,\nsegment.ts\n#EXT-X-ENDLIST\n', request: {} });
    vi.mocked(createIntranetAxios).mockReturnValue({ instance: { get } as never, destroy: vi.fn() });
    const service = new M3u8DownloadService(
      { getFfmpegPath: () => 'mock-ffmpeg' } as never,
      { getConfig: () => ({ outputDirectory, downloadMaxWorkers: 1, downloadNumRetries: 0 }) } as never,
      {} as never,
      {} as never,
    );
    const signer: HlsRequestSigner = {
      prepare: async () => {}, playlistUrl: url => url, sign: async url => url, headers: () => ({}), dispose: () => {},
    };
    /** Start a download and wait until FFmpeg has written part of the video. */
    const merging = async () => {
      vi.mocked(spawn).mockClear();
      const ffmpeg = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: vi.fn() });
      vi.mocked(spawn).mockReturnValue(ffmpeg as never);
      const download = service.startSignedDownload('test', 'https://media.example.test/playlist.m3u8', name, vi.fn(), signer, { isIntranetMode: false });
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
      await writeFile(video, 'half a video');
      return { ffmpeg, download };
    };
    const expectOnlySegments = async () => {
      expect(await readdir(outputDirectory)).not.toContain(`${name}.mp4`);
      expect(await readdir(path.join(outputDirectory, name))).toEqual(['0.ts']);
    };

    const full = await merging();
    full.ffmpeg.emit('close', 228, null);
    await expect(full.download).rejects.toThrow('FFmpeg conversion failed with code 228');
    expect(spawn).toHaveBeenCalledOnce();
    await expectOnlySegments();

    const cancelled = await merging();
    service.cancelDownload('test');
    expect(cancelled.ffmpeg.kill).toHaveBeenCalledWith('SIGKILL');
    cancelled.ffmpeg.emit('close', null, 'SIGKILL');
    await expect(cancelled.download).rejects.toThrow('Download cancelled by user');
    await expectOnlySegments();

    const retried = await merging();
    retried.ffmpeg.emit('close', 0, null);
    await expect(retried.download).resolves.toBe(video);
    expect(await readdir(outputDirectory)).toEqual([`${name}.mp4`]);
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});
