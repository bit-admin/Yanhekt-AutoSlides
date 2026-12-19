import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { defaultConfig } from '@main/platform/config/defaults';
import type { VideoProxyService } from './videoProxyService';
import type { FFmpegService } from '@main/infra/ffmpegService';
import { createLogger } from '@main/infra/logger';
import { childProcessEnv } from '@main/infra/proxyRouting';
const log = createLogger('Thumbnail');

export interface ScreenThumbnailRequest {
  kind: 'live' | 'recorded';
  /** Raw screen-recording m3u8 url (target_vga for live, session vga_url for recorded). */
  screenUrl: string;
  /** Live only. The other two raw fields, so the relabel can still find the screen. */
  liveTarget?: string;
  liveRoomUrl?: string;
  seekSeconds: number;
  /** Stable cache key: course id for live, session video_id for recorded. */
  cacheKey: string;
  token: string;
}

const isLocalProxyUrl = (url: string): boolean => url.startsWith('http://localhost:');

const FFMPEG_TIMEOUT_MS = 15000;
const LIVE_TTL_MS = 60000;

/**
 * A recorded preview belongs to a lecture and the moment it was taken at. The
 * default moment has no suffix, so previews cached without one stay in use.
 */
const diskKey = (req: Pick<ScreenThumbnailRequest, 'cacheKey' | 'seekSeconds'>): string =>
  req.seekSeconds === defaultConfig.previewSeekSeconds ? String(req.cacheKey) : `${req.cacheKey}_at${req.seekSeconds}`;

/**
 * Generates a single-frame JPEG preview from a lecture's Screen Recording
 * stream. Resolves the raw m3u8 to a playable URL via the video proxy (so
 * anti-hotlink signing / intranet rewriting are reused), then runs ffmpeg to
 * grab one frame. Returns a base64 data URL, or null on any failure (a missing
 * preview must never break the UI).
 */
export class ThumbnailService {
  private liveCache = new Map<string, { dataUrl: string; ts: number }>();

  constructor(
    private videoProxyService: VideoProxyService,
    private ffmpegService: FFmpegService
  ) {}

  async getScreenThumbnail(req: ScreenThumbnailRequest): Promise<string | null> {
    // Live may only have the screen on another field once the relabel runs.
    if (!req.cacheKey || !req.token || (!req.screenUrl && !req.liveTarget && !req.liveRoomUrl)) return null;

    // Recorded cache hits first. Live is cached by the stream that ends up on
    // the Screen label, which is only known once the relabel has run.
    if (req.kind === 'recorded') {
      const cached = this.readDiskCache(diskKey(req));
      if (cached) return cached;
    }

    const ffmpegPath = this.ffmpegService.getFfmpegPath();
    if (!ffmpegPath) return null;

    try {
      const { url: playableUrl, source } = await this.resolvePlayableUrl(req);
      if (!playableUrl) return null;
      const liveKey = `${req.cacheKey}|${source}`;
      if (req.kind === 'live') {
        const entry = this.liveCache.get(liveKey);
        if (entry && Date.now() - entry.ts < LIVE_TTL_MS) return entry.dataUrl;
      }

      const buffer = await this.grabFrame(ffmpegPath, playableUrl, req.seekSeconds);
      if (!buffer || buffer.length === 0) return null;

      const dataUrl = `data:image/jpeg;base64,${buffer.toString('base64')}`;
      if (req.kind === 'recorded') {
        this.writeDiskCache(diskKey(req), buffer);
      } else {
        this.liveCache.set(liveKey, { dataUrl, ts: Date.now() });
      }
      return dataUrl;
    } catch (error) {
      log.error('[thumbnail] Failed to generate preview:', error);
      return null;
    } finally {
      // getVideoPlaybackUrls (recorded path) starts the proxy's token-refresh
      // loop; stop it once this one-shot grab is done, unless a real playback is
      // keeping it alive.
      if (req.kind === 'recorded') {
        this.videoProxyService.stopSignatureLoopIfIdle();
      }
    }
  }

  /** The playable screen URL, plus the raw server URL it came from. */
  private async resolvePlayableUrl(req: ScreenThumbnailRequest): Promise<{ url: string; source: string }> {
    if (req.kind === 'recorded') {
      const result = await this.videoProxyService.getVideoPlaybackUrls(
        { video_id: req.cacheKey, title: '', vga_url: req.screenUrl },
        req.token
      );
      return { url: result.streams.vga?.url || '', source: req.screenUrl };
    }
    const result = await this.videoProxyService.getLiveStreamUrls(
      {
        id: req.cacheKey,
        title: '',
        target: req.liveTarget,
        target_vga: req.screenUrl,
        target_room: req.liveRoomUrl,
      },
    );
    // Keyed by the picture, so a live relabel still returns the screen. The
    // source is the server URL behind that label, so changing the relabel
    // changes the cache key instead of replaying the old picture for a minute.
    const screen = result.streams.screen;
    if (!screen?.url) return { url: '', source: screen?.original_url || '' };
    // External mode hands back the server's HTTPS address; FFmpeg reads only
    // the local proxy (the bundled build has no TLS).
    const url = isLocalProxyUrl(screen.url) ? screen.url : await this.videoProxyService.liveProxyUrl(screen.url);
    return { url, source: screen.original_url || '' };
  }

  private async grabFrame(ffmpegPath: string, url: string, seekSeconds: number): Promise<Buffer | null> {
    if (!isLocalProxyUrl(url)) return null;
    const args: string[] = [];
    // The local proxy wants its access header (FFmpeg's HLS demuxer sends it
    // on every playlist and segment request too); it adds the site's own.
    args.push('-headers', this.videoProxyService.localAccessHeaderLines());
    args.push(
      '-nostdin',
      '-ss', String(seekSeconds),
      '-i', url,
      '-frames:v', '1',
      '-an',
      '-vf', 'scale=640:-2',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-q:v', '4',
      'pipe:1'
    );

    // ffmpeg reads the proxy from its environment; give it the route the
    // proxy settings pick for this URL (none for the local proxy).
    const env = await childProcessEnv(url);
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let settled = false;
      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'ignore'], env });

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { child.kill('SIGKILL'); } catch { /* already gone */ }
        resolve(null);
      }, FFMPEG_TIMEOUT_MS);

      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(code === 0 && chunks.length > 0 ? Buffer.concat(chunks) : null);
      });
    });
  }

  private cachePath(cacheKey: string): string {
    // cacheKey is typed string but the backend can send a numeric video_id, so
    // coerce before string ops.
    const safe = String(cacheKey).replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(app.getPath('userData'), 'thumbnails', `${safe}.jpg`);
  }

  private readDiskCache(cacheKey: string): string | null {
    try {
      const file = this.cachePath(cacheKey);
      if (!fs.existsSync(file)) return null;
      const buffer = fs.readFileSync(file);
      if (buffer.length === 0) return null;
      return `data:image/jpeg;base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }

  private writeDiskCache(cacheKey: string, buffer: Buffer): void {
    try {
      const file = this.cachePath(cacheKey);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buffer);
    } catch (error) {
      log.error('[thumbnail] Failed to write disk cache:', error);
    }
  }
}
