import fs from 'fs';
import { ensureWritableOutputDir } from '@main/infra/outputDir';
import { expandTilde } from '@main/infra/pathUtils';
import path from 'path';
import type { AxiosInstance } from 'axios';
import { isHttpCancel, isHttpError } from '@main/infra/http';
import { spawn } from 'child_process';
import { pipeline } from 'stream/promises';
import { FFmpegService } from '@main/infra/ffmpegService';
import { ConfigService } from '@main/platform/configService';
import { IntranetMappingService, type IntranetRoute } from '@main/platform/intranetMappingService';
import { ApiClient } from '@main/platform/apiClient';
import { formatEmptyRecording, formatSegmentsMissing, isEmptyMediaPlaylist, parseRecordingProblem } from '@common/recordingProblems';
import { createIntranetAxios, type IntranetAxiosBundle } from '@main/infra/intranetTransport';
import { createLogger } from '@main/infra/logger';
import { ProxyAuth } from './videoProxy/proxyAuth';
import { COPYRIGHT_LONG, COPYRIGHT_SHORT } from '@common/copyrightNotice';
import { ensureCopyrightNotice } from '@main/infra/copyrightNoticeFile';

/** Copyright reminder written into the MP4's copyright and comment tags on remux. */
const COPYRIGHT_MP4_TAGS = ['-metadata', `copyright=${COPYRIGHT_SHORT}`, '-metadata', `comment=${COPYRIGHT_LONG}`];

const log = createLogger('M3u8Download');

export interface DownloadProgress {
  current: number;
  total: number;
  phase: number; // 0: downloading, 1: processing, 2: completed
}

/**
 * Remove the temporary artifacts produced by an M3U8 download: the TS segment
 * directory (`<outputDir>/<name>/`), the rewritten playlist (`.m3u8`) and the
 * FFmpeg concat list (`.concat`). The final `.mp4` is intentionally left alone.
 * Safe no-op when files don't exist.
 */
function removeDownloadTempFiles(outputDir: string, name: string): void {
  try {
    const workDir = path.join(outputDir, name);
    const filePath = path.join(outputDir, name);

    // Delete all TS files and the segment directory
    if (fs.existsSync(workDir)) {
      const files = fs.readdirSync(workDir);
      for (const file of files) {
        fs.unlinkSync(path.join(workDir, file));
      }
      fs.rmdirSync(workDir);
    }

    // Delete the m3u8 and concat files
    if (fs.existsSync(`${filePath}.m3u8`)) {
      fs.unlinkSync(`${filePath}.m3u8`);
    }
    if (fs.existsSync(`${filePath}.concat`)) {
      fs.unlinkSync(`${filePath}.concat`);
    }
  } catch (error) {
    log.error("Error deleting temporary files:", error);
  }
}

/**
 * Per-download overrides of what is otherwise read from the app's settings.
 * The command line downloader uses them for `--output` / `--intranet`, which
 * apply to one run and are never written back to the config.
 */
export interface DownloadOverrides {
  outputDir?: string;
  isIntranetMode?: boolean;
}

/**
 * How one HLS download's requests are signed and what they carry. Yanhekt's
 * CDN wants an encrypted path, a video token and a rolling signature
 * (`YanhektHlsSigner`); Yanhe 2.0 signs each `/play/` path on its own. The
 * downloader itself (segment pool, resume, FFmpeg remux, intranet route) is
 * the same for both.
 */
export interface HlsRequestSigner {
  /** Called once before the first request: fetch whatever signing needs. */
  prepare(): Promise<void>;
  /** The playlist URL as it is first requested. */
  playlistUrl(url: string): string;
  /** The URL to request now. May reject for a URL it will not sign. */
  sign(url: string): Promise<string>;
  /** The server answered 403 to `signedUrl`: drop whatever signed it, so the next `sign` starts afresh. */
  rejected?(signedUrl: string): void;
  /** Headers for every request. */
  headers(): Record<string, string>;
  /** Extra request options, e.g. `maxRedirects: 0` where a signature must not follow a redirect. */
  readonly requestOptions?: { maxRedirects?: number };
  /** Stop whatever `prepare` started. */
  dispose(): void;
}

/**
 * Yanhekt's CDN: path encryption, a video token and a per-request signature.
 * The token lives about 10 minutes, so it comes from the same `ProxyAuth` as
 * playback: renewed after `videoTokenRefreshSeconds`, and dropped on a 403.
 */
class YanhektHlsSigner implements HlsRequestSigner {
  private readonly auth: ProxyAuth;
  private readonly baseHeaders: Record<string, string> = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.3",
    "Origin": "https://www.yanhekt.cn",
    "referer": "https://www.yanhekt.cn/",
    "xdomain-client": "web_user",
    "Xdomain-Client": "web_user",
    "Xclient-Version": "v1",
  };

  constructor(
    apiClient: ApiClient,
    private readonly configService: ConfigService,
    private readonly loginToken: string,
  ) {
    this.auth = new ProxyAuth(apiClient, configService);
    this.auth.setLoginToken(loginToken);
  }

  async prepare(): Promise<void> {
    try {
      await this.auth.refreshTokenAndSignature();
    } catch (error) {
      log.error("Error getting token:", error);
      throw new Error("获取 Token 失败", { cause: error });
    }
    // No login token (the command line downloader) is anonymous too: an
    // empty `Bearer ` header is not the same as no header.
    if (this.loginToken && !this.configService.getPreferAnonymousApiRequests()) {
      this.baseHeaders["Authorization"] = "Bearer " + this.loginToken;
    }
  }

  playlistUrl(url: string): string {
    return this.auth.encryptURL(url);
  }

  async sign(url: string): Promise<string> {
    const { videoToken, timestamp, signature } = await this.auth.refreshTokenAndSignature();
    if (!videoToken) throw new Error("获取 Token 失败");
    return this.auth.addSignatureForUrl(url, videoToken, timestamp!, signature!);
  }

  rejected(signedUrl: string): void {
    // Only the token that was refused: one another worker has just fetched stays.
    const token = /[?&]Xvideo_Token=([^&]*)/.exec(signedUrl)?.[1];
    if (token !== undefined) this.auth.invalidateToken(token);
  }

  headers(): Record<string, string> {
    return this.baseHeaders;
  }

  dispose(): void { /* nothing started: the token is renewed on demand */ }
}

export class M3u8DownloadService {
  private ffmpegService: FFmpegService;
  private configService: ConfigService;
  private intranetMapping: IntranetMappingService;
  private apiClient: ApiClient;
  private activeDownloads = new Map<string, M3u8Downloader>();

  constructor(ffmpegService: FFmpegService, configService: ConfigService, intranetMapping: IntranetMappingService, apiClient: ApiClient) {
    this.ffmpegService = ffmpegService;
    this.configService = configService;
    this.intranetMapping = intranetMapping;
    this.apiClient = apiClient;
  }

  async startDownload(
    downloadId: string,
    m3u8Url: string,
    outputName: string,
    progressCallback: (progress: DownloadProgress) => void,
    loginToken: string,
    overrides: DownloadOverrides = {}
  ): Promise<string> {
    const signer = new YanhektHlsSigner(this.apiClient, this.configService, loginToken);
    return this.startSignedDownload(downloadId, m3u8Url, outputName, progressCallback, signer, overrides);
  }

  /**
   * Download any HLS recording whose requests `signer` knows how to sign, into
   * the output folder as `<outputName>.mp4`, with the same segment pool,
   * resume, remux and intranet route as a Yanhekt download. Answers the
   * finished file's path: the folder is fixed here, at the start, so a
   * folder changed in Settings meanwhile does not move it.
   */
  async startSignedDownload(
    downloadId: string,
    m3u8Url: string,
    outputName: string,
    progressCallback: (progress: DownloadProgress) => void,
    signer: HlsRequestSigner,
    overrides: DownloadOverrides = {}
  ): Promise<string> {
    if (this.activeDownloads.has(downloadId)) {
      throw new Error('Download already in progress');
    }

    const configured = expandTilde(this.configService.getConfig().outputDirectory);
    const outputDir = expandTilde(overrides.outputDir ?? this.configService.getConfig().outputDirectory);
    // The configured output folder is not recreated when its drive is away; a
    // folder named on the command line is created as asked.
    await ensureWritableOutputDir(configured, outputDir);
    // A command line run names its route outright and means it. The app asks
    // the route service, whose Auto mode may fall back to the public network.
    let route: IntranetRoute;
    if (overrides.isIntranetMode !== undefined) {
      route = { intranet: overrides.isIntranetMode, publicFallback: false };
    } else {
      await this.intranetMapping.ensureFresh();
      route = this.intranetMapping.route();
    }

    const downloader = new M3u8Downloader(
      m3u8Url,
      outputDir,
      outputName,
      progressCallback,
      route,
      this.ffmpegService,
      this.intranetMapping,
      signer,
      this.configService.getConfig().downloadMaxWorkers,
      this.configService.getConfig().downloadNumRetries
    );

    this.activeDownloads.set(downloadId, downloader);

    try {
      await downloader.start();
    } finally {
      this.activeDownloads.delete(downloadId);
    }
    return path.resolve(path.join(outputDir, `${outputName}.mp4`));
  }

  cancelDownload(downloadId: string): void {
    const downloader = this.activeDownloads.get(downloadId);
    if (downloader) {
      downloader.stop();
      this.activeDownloads.delete(downloadId);
    }
  }

  isDownloadActive(downloadId: string): boolean {
    return this.activeDownloads.has(downloadId);
  }

  /**
   * Delete leftover temp files for an errored/cancelled download. `outputName`
   * is the sanitized name the download was started with. Safe no-op when no
   * temp files exist. The final `.mp4` (if any) is left untouched.
   */
  cleanupTempFiles(outputName: string): void {
    const outputDir = this.configService.getConfig().outputDirectory;
    removeDownloadTempFiles(outputDir, outputName);
  }
}

class M3u8Downloader {
  private url: string;
  private outputDir: string;
  private name: string;
  private progressCallback: (progress: DownloadProgress) => void;
  private route: IntranetRoute;
  private ffmpegService: FFmpegService;
  private intranetMapping: IntranetMappingService;
  private signer: HlsRequestSigner;

  private workDir: string;
  private filePath: string;
  private frontUrl: string | null = null;
  private tsUrlList: string[] = [];
  private successSum = 0;
  private tsSum = 0;
  private isRunning = false;
  private shouldStop = false;
  private maxWorkers: number;
  private numRetries: number;
  private ffmpegProcess: any = null;
  private axiosInstance: AxiosInstance | null = null;
  private axiosBundle: IntranetAxiosBundle | null = null;
  private abortController: AbortController | null = null;

  // Agents are lazily constructed per axios instance so we can pick up the
  // current intranet-interface binding without restarting downloads.

  constructor(
    url: string,
    outputDir: string,
    name: string,
    progressCallback: (progress: DownloadProgress) => void,
    route: IntranetRoute,
    ffmpegService: FFmpegService,
    intranetMapping: IntranetMappingService,
    signer: HlsRequestSigner,
    maxWorkers: number,
    numRetries: number
  ) {
    this.url = url;
    this.outputDir = outputDir;
    this.name = name;
    this.progressCallback = progressCallback;
    this.route = route;
    this.ffmpegService = ffmpegService;
    this.intranetMapping = intranetMapping;
    this.signer = signer;
    this.maxWorkers = maxWorkers;
    this.numRetries = numRetries;

    this.workDir = path.join(outputDir, name);
    this.filePath = path.join(outputDir, name);

    // Create directory if it doesn't exist
    if (!fs.existsSync(path.dirname(this.filePath))) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      void ensureCopyrightNotice(path.dirname(this.filePath));
    }
  }

  async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.shouldStop = false;
    this.abortController = new AbortController();

    this.url = this.signer.playlistUrl(this.url);

    try {
      await this.signer.prepare();
      await this.getM3u8Info(this.url, this.numRetries);

      log.debug(`Downloading: ${this.name}`);
      log.debug(`Save path: ${this.filePath}`);

      // Create directory for TS files
      // Not recursive: the output folder was checked when the download was
      // accepted, and if it has gone since (drive unplugged) this must fail
      // rather than rebuild the path on the system disk.
      if (!fs.existsSync(this.workDir)) {
        fs.mkdirSync(this.workDir);
      }

      // Download all TS files
      await this.downloadAllTsFiles();

      if (this.shouldStop) {
        log.debug(`Download cancelled --> ${this.name}`);
        throw new Error('Download cancelled by user');
      }

      // Hand FFmpeg only a complete set, or its failure is all the user sees.
      this.verifySegments();

      // Processing starts at zero; the finished segment count belongs to phase 0.
      this.progressCallback({ current: 0, total: 100, phase: 1 });
      await this.outputMp4();
      await this.deleteFiles();
      log.info(`Download successfully --> ${this.name}`);
      this.progressCallback({ current: this.successSum, total: this.tsSum, phase: 2 });
    } catch (error) {
      log.error("Download failed:", error);
      // Nothing worth resuming from a recording the server has no video for.
      if (parseRecordingProblem(error)?.kind === 'empty') {
        removeDownloadTempFiles(this.outputDir, this.name);
      }
      throw error;
    } finally {
      this.cleanup();
      this.isRunning = false;
    }
  }

  stop(): void {
    this.shouldStop = true;
    this.isRunning = false;

    this.signer.dispose();
    this.abortController?.abort();
    this.destroyNetworkResources();

    // Force kill FFmpeg process if it's running
    if (this.ffmpegProcess) {
      log.debug(`Force killing FFmpeg process for: ${this.name}`);
      try {
        this.ffmpegProcess.kill('SIGKILL');
        this.ffmpegProcess = null;
      } catch (error) {
        log.error('Error killing FFmpeg process:', error);
      }
    }
  }

  private getRequestSignal(): AbortSignal | undefined {
    return this.abortController?.signal;
  }

  private getAxiosInstance(): AxiosInstance {
    if (this.axiosInstance) {
      return this.axiosInstance;
    }

    // Agent construction, NIC binding and the Host-preserving rewrite all live
    // in createIntranetAxios — shared with the mic-audio downloader so the two
    // cannot drift apart on intranet behaviour.
    const bundle = createIntranetAxios({
      intranetMapping: this.intranetMapping,
      isIntranetMode: this.route.intranet,
      publicFallback: this.route.publicFallback,
      maxSockets: this.maxWorkers,
    });

    this.axiosBundle = bundle;
    this.axiosInstance = bundle.instance;
    return bundle.instance;
  }

  private cleanup(): void {
    this.signer.dispose();
    this.destroyNetworkResources();
  }

  private destroyNetworkResources(): void {
    this.axiosBundle?.destroy();
    this.axiosBundle = null;
    this.axiosInstance = null;
    this.abortController = null;
  }

  private async getM3u8Info(m3u8Url: string, numRetries: number): Promise<void> {
    try {
      const url = await this.signer.sign(m3u8Url);

      const axiosInstance = this.getAxiosInstance();
      const response = await axiosInstance.get(url, {
        ...this.signer.requestOptions,
        timeout: 30000,
        validateStatus: null,
        headers: this.signer.headers(),
        signal: this.getRequestSignal()
      });

      if (response.status !== 200) {
        if (response.status === 403) this.signer.rejected?.(url);
        throw new Error(`Failed to get m3u8 info: ${response.status}`);
      }

      // In intranet mode the response URL carries the mapped IP, and a segment
      // URL built on a bare IP would get neither the rewrite nor its Host
      // header. Keep the playlist's own origin so root-absolute lines stay on
      // the hostname.
      this.frontUrl = this.route.intranet
        ? new URL(m3u8Url).origin
        : response.request.res?.responseUrl?.split(response.request.path)[0] ||
          m3u8Url.substring(0, m3u8Url.lastIndexOf('/'));

      const responseText = response.data;

      // Check if this is a master playlist
      if (responseText.includes("EXT-X-STREAM-INF")) {
        // Extract the variant stream URL and recursively call this method
        const lines = responseText.split('\n');
        for (const line of lines) {
          if (line.startsWith('#')) continue;

          let variantUrl;
          if (line.startsWith('http')) {
            variantUrl = line;
          } else if (line.startsWith('/')) {
            variantUrl = this.frontUrl + line;
          } else {
            variantUrl = m3u8Url.substring(0, m3u8Url.lastIndexOf('/') + 1) + line;
          }

          await this.getM3u8Info(variantUrl, this.numRetries);
          break;
        }
      } else {
        // Process the media playlist
        await this.getTsUrls(responseText);
      }
    } catch (error) {
      log.error("Error getting M3U8 info:", error);
      // Refetching returns the same empty playlist; fail now.
      if (parseRecordingProblem(error)) throw error;
      if (numRetries > 0 && !this.shouldStop) {
        await this.getM3u8Info(m3u8Url, numRetries - 1);
      } else {
        throw error;
      }
    }
  }

  private async getTsUrls(m3u8TextStr: string): Promise<void> {
    if (isEmptyMediaPlaylist(m3u8TextStr)) {
      log.warn(`Server returned an empty recording for ${this.name}:`, m3u8TextStr);
      throw new Error(formatEmptyRecording());
    }

    let newM3u8Str = "";
    let tsCount = 0;

    const lines = m3u8TextStr.split('\n');
    for (const line of lines) {
      if (line.includes('#')) {
        if (line.includes('EXT-X-KEY') && line.includes('URI=')) {
          if (fs.existsSync(path.join(this.workDir, 'key'))) {
            continue;
          }

          const key = await this.downloadKey(line, 5);
          if (key) {
            newM3u8Str += `${key}\n`;
            continue;
          }
        }

        newM3u8Str += `${line}\n`;

        if (line.includes('EXT-X-ENDLIST')) {
          break;
        }
      } else if (line.trim() !== '') {
        let tsUrl;
        if (line.startsWith('http')) {
          tsUrl = line;
        } else if (line.startsWith('/')) {
          tsUrl = this.frontUrl + line;
        } else {
          tsUrl = this.url.substring(0, this.url.lastIndexOf('/') + 1) + line;
        }

        this.tsUrlList.push(tsUrl);
        newM3u8Str += `${tsCount}.ts\n`;
        tsCount++;
      }
    }

    this.tsSum = tsCount;

    log.debug(`Generated m3u8 file: ${this.filePath}.m3u8`);
    log.debug(`Total ${tsCount} TS file segments`);

    // Save m3u8 file
    fs.writeFileSync(`${this.filePath}.m3u8`, newM3u8Str);

    // Generate ffmpeg concat format file
    let concatContent = '';
    for (let i = 0; i < tsCount; i++) {
      concatContent += `file '${path.join(this.workDir, `${i}.ts`).replace(/'/g, "'\\''").replace(/\\/g, "/")}'\n`;
    }
    fs.writeFileSync(`${this.filePath}.concat`, concatContent);
  }

  private async downloadAllTsFiles(): Promise<void> {
    const downloadPromises: Promise<void>[] = [];
    let index = 0;

    const downloadNext = async (): Promise<void> => {
      if (index >= this.tsUrlList.length || this.shouldStop) return;

      const currentIndex = index++;
      const tsUrl = this.tsUrlList[currentIndex];
      const outputPath = path.join(this.workDir, `${currentIndex}.ts`);

      try {
        if (this.shouldStop) {
          log.debug(`Download cancelled during TS file ${currentIndex}`);
          return;
        }
        await this.downloadTs(tsUrl, outputPath, this.numRetries);
      } catch (error) {
        if (this.shouldStop) {
          log.debug(`Download cancelled, stopping TS file ${currentIndex}`);
          return;
        }
        log.error(`Failed to download TS file ${currentIndex}:`, error);
      }

      await downloadNext();
    };

    // Start multiple download workers
    for (let i = 0; i < this.maxWorkers && i < this.tsUrlList.length; i++) {
      downloadPromises.push(downloadNext());
    }

    await Promise.all(downloadPromises);

    if (this.shouldStop) {
      throw new Error('Download cancelled during TS file download');
    }
  }

  private async downloadTs(tsUrlOriginal: string, outputPath: string, numRetries: number): Promise<void> {
    if (this.shouldStop) return;

    try {
      // Check if file already exists (for resume functionality)
      if (fs.existsSync(outputPath)) {
        this.successSum++;
        this.progressCallback({ current: this.successSum, total: this.tsSum, phase: 0 });
        return;
      }

      const tsUrl = await this.signer.sign(tsUrlOriginal.split('\n')[0]);
      const axiosInstance = this.getAxiosInstance();
      const response = await axiosInstance.get(tsUrl, {
        ...this.signer.requestOptions,
        responseType: 'stream',
        timeout: 60000,
        headers: this.signer.headers(),
        signal: this.getRequestSignal(),
        validateStatus: null
      });

      if (response.status === 200) {
        await pipeline(response.data, fs.createWriteStream(outputPath));
        this.successSum++;
        this.progressCallback({ current: this.successSum, total: this.tsSum, phase: 0 });
      } else if (numRetries > 0 && !this.shouldStop) {
        response.data?.destroy?.();
        // An expired video token: the retry signs with a fresh one.
        if (response.status === 403) this.signer.rejected?.(tsUrl);
        await this.downloadTs(tsUrlOriginal, outputPath, numRetries - 1);
      } else {
        response.data?.destroy?.();
        throw new Error(`TS segment request failed: ${response.status}`);
      }
    } catch (error) {
      if (this.shouldStop || isHttpCancel(error)) {
        if (fs.existsSync(outputPath)) {
          fs.unlinkSync(outputPath);
        }
        return;
      }

      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath);
      }

      if (numRetries > 0 && !this.shouldStop) {
        await this.downloadTs(tsUrlOriginal, outputPath, numRetries - 1);
      } else {
        throw error;
      }
    }
  }

  /**
   * Throw unless every segment is on disk with data. A 0-byte segment counts as
   * missing and is deleted so a retry fetches it again (the resume path skips
   * any file that exists). All segments present but all empty is the server's
   * empty-recording shape, reported as such.
   */
  private verifySegments(): void {
    let missing = 0;
    let bytes = 0;
    let empty = 0;
    for (let i = 0; i < this.tsSum; i++) {
      const segmentPath = path.join(this.workDir, `${i}.ts`);
      if (!fs.existsSync(segmentPath)) {
        missing++;
        continue;
      }
      const size = fs.statSync(segmentPath).size;
      if (size === 0) {
        empty++;
        fs.unlinkSync(segmentPath);
      }
      bytes += size;
    }

    if (this.tsSum > 0 && missing === 0 && bytes === 0) {
      log.warn(`All ${this.tsSum} segments of ${this.name} are empty`);
      throw new Error(formatEmptyRecording());
    }
    if (missing + empty > 0) {
      log.warn(`${missing} missing and ${empty} empty of ${this.tsSum} segments for ${this.name}`);
      throw new Error(formatSegmentsMissing(missing + empty, this.tsSum));
    }
  }

  private async downloadKey(keyLine: string, numRetries: number): Promise<string | null> {
    let keyRequestUrl: string | null = null;
    try {
      const match = keyLine.match(/URI=['"].*?['"]/);
      if (!match) return null;

      const midPart = match[0];
      const mayKeyUrl = midPart.substring(5, midPart.length - 1);

      let trueKeyUrl;
      if (mayKeyUrl.startsWith('http')) {
        trueKeyUrl = mayKeyUrl;
      } else if (mayKeyUrl.startsWith('/')) {
        trueKeyUrl = this.frontUrl + mayKeyUrl;
      } else {
        trueKeyUrl = this.url.substring(0, this.url.lastIndexOf('/') + 1) + mayKeyUrl;
      }

      const signedUrl = await this.signer.sign(trueKeyUrl);
      keyRequestUrl = signedUrl;

      const axiosInstance = this.getAxiosInstance();
      const response = await axiosInstance.get(signedUrl, {
        ...this.signer.requestOptions,
        responseType: 'arraybuffer',
        timeout: 30000,
        headers: this.signer.headers(),
        signal: this.getRequestSignal()
      });

      const keyPath = path.join(this.workDir, 'key');
      fs.writeFileSync(keyPath, response.data);

      return `${keyLine.split(midPart)[0]}URI="./${this.name}/key"${keyLine.split(midPart)[1] || ''}`;
    } catch (error) {
      log.error("Error downloading key:", error);
      if (keyRequestUrl && isHttpError(error) && error.response?.status === 403) this.signer.rejected?.(keyRequestUrl);

      const keyPath = path.join(this.workDir, 'key');
      if (fs.existsSync(keyPath)) {
        fs.unlinkSync(keyPath);
      }

      if (numRetries > 0 && !this.shouldStop) {
        return await this.downloadKey(keyLine, numRetries - 1);
      }

      return null;
    }
  }

  private async outputMp4(): Promise<void> {
    return new Promise((resolve, reject) => {
      log.debug("Starting MP4 conversion...");

      const ffmpegPath = this.ffmpegService.getFfmpegPath();
      if (!ffmpegPath) {
        reject(new Error('FFmpeg not available'));
        return;
      }

      const mp4FilePath = path.resolve(`${this.filePath}.mp4`);
      const concatFilePath = path.resolve(`${this.filePath}.concat`);

      log.debug("Concat file path:", concatFilePath);
      log.debug("Output MP4 path:", mp4FilePath);

      // Use spawn to execute ffmpeg
      this.ffmpegProcess = spawn(ffmpegPath, [
        '-y', // Overwrite output files without asking
        '-f', 'concat',
        '-safe', '0',
        '-i', concatFilePath,
        '-c', 'copy',
        '-bsf:a', 'aac_adtstoasc',
        ...COPYRIGHT_MP4_TAGS,
        '-movflags', '+faststart',
        mp4FilePath
      ]);

      let progressPercent = 0;
      let stderrOutput = '';

      this.ffmpegProcess.stderr?.on('data', (data: Buffer) => {
        const output = data.toString();
        stderrOutput = (stderrOutput + output).slice(-4000);

        // Parse progress from stderr output
        if (output.includes('time=')) {
          const timeMatch = output.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
          if (timeMatch) {
            const hours = parseInt(timeMatch[1]);
            const minutes = parseInt(timeMatch[2]);
            const seconds = parseFloat(timeMatch[3]);
            const currentTime = hours * 3600 + minutes * 60 + seconds;

            // Estimate progress (this is rough since we don't know total duration)
            progressPercent = Math.min(Math.floor((currentTime / 3600) * 100), 99);
            this.progressCallback({ current: progressPercent, total: 100, phase: 1 });
          }
        }
      });

      this.ffmpegProcess.on('close', (code: number, signal: string) => {
        this.ffmpegProcess = null; // Clear the process reference

        if (this.shouldStop) {
          // If stopped, don't continue processing
          reject(new Error('Download cancelled by user'));
          return;
        }

        if (code === 0) {
          log.info("MP4 conversion completed successfully");
          this.progressCallback({ current: 100, total: 100, phase: 1 });
          resolve();
        } else {
          log.error(`FFmpeg process exited with code ${code}, signal ${signal}`);
          if (stderrOutput) {
            log.error('FFmpeg stderr:', stderrOutput.slice(-2000)); // Last 2000 chars
          }

          // Check if output file exists despite error
          if (fs.existsSync(mp4FilePath)) {
            log.debug("MP4 file generated despite FFmpeg error");
            this.progressCallback({ current: 100, total: 100, phase: 1 });
            resolve();
          } else {
            // Try fallback method
            this.fallbackOutputMp4(resolve, reject);
          }
        }
      });

      this.ffmpegProcess.on('error', (error: Error) => {
        this.ffmpegProcess = null; // Clear the process reference
        log.error(`FFmpeg error: ${error.message}`);
        if (!this.shouldStop) {
          this.fallbackOutputMp4(resolve, reject);
        } else {
          reject(new Error('Download cancelled by user'));
        }
      });
    });
  }

  private fallbackOutputMp4(resolve: () => void, reject: (error: Error) => void): void {
    log.debug("Using fallback conversion method...");

    const ffmpegPath = this.ffmpegService.getFfmpegPath();
    if (!ffmpegPath) {
      reject(new Error('FFmpeg not available'));
      return;
    }

    const mp4FilePath = path.resolve(`${this.filePath}.mp4`);
    const m3u8FilePath = path.resolve(`${this.filePath}.m3u8`);

    this.ffmpegProcess = spawn(ffmpegPath, [
      '-y', // Overwrite output files without asking
      '-allowed_extensions', 'ALL',
      '-i', m3u8FilePath,
      '-c', 'copy',
      ...COPYRIGHT_MP4_TAGS,
      '-movflags', '+faststart',
      mp4FilePath
    ]);

    let progressPercent = 0;
    let stderrOutput = '';

    this.ffmpegProcess.stderr?.on('data', (data: Buffer) => {
      const output = data.toString();
      stderrOutput = (stderrOutput + output).slice(-4000);

      if (output.includes('time=')) {
        const timeMatch = output.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
        if (timeMatch) {
          const hours = parseInt(timeMatch[1]);
          const minutes = parseInt(timeMatch[2]);
          const seconds = parseFloat(timeMatch[3]);
          const currentTime = hours * 3600 + minutes * 60 + seconds;

          progressPercent = Math.min(Math.floor((currentTime / 3600) * 100), 99);
          this.progressCallback({ current: progressPercent, total: 100, phase: 1 });
        }
      }
    });

    this.ffmpegProcess.on('close', (code: number, signal: string) => {
      this.ffmpegProcess = null; // Clear the process reference

      if (this.shouldStop) {
        // If stopped, don't continue processing
        reject(new Error('Download cancelled by user'));
        return;
      }

      if (code === 0 || fs.existsSync(mp4FilePath)) {
        log.debug("Fallback MP4 conversion completed");
        this.progressCallback({ current: 100, total: 100, phase: 1 });
        resolve();
      } else {
        log.error(`Fallback FFmpeg exited with code ${code}, signal ${signal}`);
        if (stderrOutput) {
          log.error('Fallback FFmpeg stderr:', stderrOutput.slice(-2000));
        }
        reject(new Error(`FFmpeg conversion failed with code ${code}, signal ${signal}`));
      }
    });

    this.ffmpegProcess.on('error', (error: Error) => {
      this.ffmpegProcess = null; // Clear the process reference
      if (!this.shouldStop) {
        reject(new Error(`Fallback FFmpeg error: ${error.message}`));
      } else {
        reject(new Error('Download cancelled by user'));
      }
    });
  }

  private async deleteFiles(): Promise<void> {
    removeDownloadTempFiles(this.outputDir, this.name);
  }

}
