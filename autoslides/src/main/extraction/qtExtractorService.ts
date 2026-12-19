import { spawn, type ChildProcess } from 'child_process';
import { ensureWritableOutputDir } from '@main/infra/outputDir';
import { expandTilde } from '@main/infra/pathUtils';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { dialog } from 'electron';
import { ConfigService } from '@main/platform/configService';
import { sharpService } from '@main/infra/sharpService';
import { qtSupportsWriteTimeline } from '@common/qtExtractorFeatures';
import { createLogger } from '@main/infra/logger';
import { linuxAppImageInstallPath } from '@main/infra/extractorAppImagePath';
import { withPngCopyright } from '@main/infra/pngCopyright';
import { probeExtractorVersion } from './extractorHelper/versionProbe';
const log = createLogger('QtExtractor');

/**
 * Which extractor a path is: AutoSlides Extractor Helper (managed by this
 * app), the AutoSlides Extractor desktop app in one of its install
 * locations, or an executable the user picked somewhere else.
 */
export type QtExtractorSource = 'helper' | 'app' | 'custom';

export interface QtExtractorStatus {
  ok: boolean;
  path: string;
  resolvedPath: string;          // Path actually checked (after auto-detect fallback)
  version?: string;
  error?: string;
  /** Set whenever `resolvedPath` is. */
  source?: QtExtractorSource;
}

/** What the Qt service needs from the helper's installer. */
export interface ExtractorHelperLocator {
  installedExecutable(): string | null;
  isHelperPath(candidate: string): boolean;
}

export interface QtExtractorRunParams {
  ssimThreshold: number;
  enableDownsampling: boolean;
  downsampleWidth: number;
  downsampleHeight: number;
  chunkSize?: number;            // default 100 per instruction
}

export interface QtExtractorEventHandlers {
  onProgress?: (percent: number) => void;
  onSlidesExtracted?: (slidesDir: string, count: number) => void;
  onCompleted?: (result: { slideCount: number; slidesDir: string }) => void;
  onError?: (message: string, category?: string) => void;
  onCancelled?: () => void;
}

interface NDJsonEvent {
  v?: number;
  event: string;
  ts?: string;
  [key: string]: unknown;
}

const DEFAULT_BINARY_PATHS: Record<NodeJS.Platform, string[]> = {
  darwin: [
    '/Applications/AutoSlides Extractor.app/Contents/MacOS/AutoSlidesExtractor'
  ],
  win32: [
    'C:\\Program Files\\AutoSlides Extractor\\AutoSlidesExtractor.exe',
    'C:\\Program Files (x86)\\AutoSlides Extractor\\AutoSlidesExtractor.exe'
  ],
  // .deb (a /usr/bin symlink points at the /opt copy); the AppImage is added at
  // runtime because its path is under the home folder.
  linux: [
    '/opt/autoslides-extractor/bin/AutoSlidesExtractor',
    '/usr/bin/AutoSlidesExtractor'
  ],
  aix: [],
  android: [],
  freebsd: [],
  haiku: [],
  openbsd: [],
  sunos: [],
  cygwin: [],
  netbsd: []
};

export class QtExtractorService {
  private configService: ConfigService;
  // One entry per extraction from the moment it is asked for, not from the
  // moment its process exists: the output folder check and the version probe
  // come first, and a cancel that arrives during them must still stop the run.
  private jobs: Map<string, { cancelled: boolean; child: ChildProcess | null }> = new Map();

  private helper: ExtractorHelperLocator | null;

  constructor(configService: ConfigService, helper: ExtractorHelperLocator | null = null) {
    this.configService = configService;
    this.helper = helper;
  }

  /** The desktop app's install locations on this platform. */
  private appLocations(): string[] {
    const candidates = [...(DEFAULT_BINARY_PATHS[process.platform] ?? [])];
    if (process.platform === 'linux') candidates.push(linuxAppImageInstallPath());
    return candidates;
  }

  sourceOf(binaryPath: string): QtExtractorSource {
    if (this.helper?.isHelperPath(binaryPath)) return 'helper';
    const resolved = path.resolve(binaryPath);
    if (this.appLocations().some((candidate) => path.resolve(candidate) === resolved)) return 'app';
    return 'custom';
  }

  resolveBinaryPath(): string {
    const userPath = (this.configService.getQtExtractorConfig().binaryPath || '').trim();
    log.debug('Checking AutoSlides Extractor executable');
    log.debug('Platform:', process.platform);
    log.debug('Resources path:', process.resourcesPath);
    log.debug('Configured AutoSlides Extractor path:', userPath || '(auto-detect)');

    if (userPath) {
      log.debug('Checking configured AutoSlides Extractor path:', userPath);
      if (fs.existsSync(userPath)) {
        log.debug('AutoSlides Extractor path (configured):', userPath);
        return userPath;
      }
      log.debug('Configured AutoSlides Extractor path does not exist');
    }

    // AutoSlides Extractor Helper first, then the desktop app.
    const helperPath = this.helper?.installedExecutable();
    if (helperPath) {
      log.debug('AutoSlides Extractor path (helper):', helperPath);
      return helperPath;
    }

    const candidates = this.appLocations();
    if (candidates.length === 0) {
      log.debug('No default AutoSlides Extractor paths for platform:', process.platform);
    }
    for (const candidate of candidates) {
      log.debug('Checking default AutoSlides Extractor path:', candidate);
      if (fs.existsSync(candidate)) {
        log.debug('AutoSlides Extractor path (default):', candidate);
        return candidate;
      }
      log.debug('Default AutoSlides Extractor path does not exist:', candidate);
    }
    log.debug('No AutoSlides Extractor executable found');
    return userPath; // may be '' or a missing path; caller treats as "not found"
  }

  async verifyBinary(explicitPath?: string): Promise<QtExtractorStatus> {
    const explicit = explicitPath?.trim();
    if (explicit) {
      log.debug('Checking explicit AutoSlides Extractor path:', explicit);
    }
    const resolved = explicit || this.resolveBinaryPath();
    const userConfigured = (this.configService.getQtExtractorConfig().binaryPath || '').trim();
    log.debug('Verifying AutoSlides Extractor executable:', resolved || '(none)');

    if (!resolved) {
      log.debug('AutoSlides Extractor verification failed: executable path is not configured or detected');
      return {
        ok: false,
        path: userConfigured,
        resolvedPath: '',
        error: 'AutoSlides Extractor binary not found. Install it or pick a path manually.'
      };
    }

    if (!fs.existsSync(resolved)) {
      log.debug('AutoSlides Extractor verification failed: path does not exist:', resolved);
      return {
        ok: false,
        path: userConfigured,
        resolvedPath: resolved,
        error: `Path does not exist: ${resolved}`
      };
    }

    const source = this.sourceOf(resolved);
    const probe = await probeExtractorVersion(resolved);
    if (probe.ok) {
      log.debug('AutoSlides Extractor path (executable works):', resolved);
      log.debug('AutoSlides Extractor version:', probe.version, `(${source})`);
      return { ok: true, path: userConfigured, resolvedPath: resolved, version: probe.version, source };
    }
    // Builds older than `--version --json` still answer `--help --json`; their version stays unknown.
    log.debug('AutoSlides Extractor version probe failed, trying --help:', probe.error);
    const help = await this.probeHelp(resolved);
    if (help === true) {
      log.debug('AutoSlides Extractor path (executable works, version unknown):', resolved);
      return { ok: true, path: userConfigured, resolvedPath: resolved, source };
    }
    log.debug('AutoSlides Extractor verification failed:', help);
    return { ok: false, path: userConfigured, resolvedPath: resolved, error: help, source };
  }

  /** True when `--help --json` prints a `help` event, else the error to show. */
  private probeHelp(binaryPath: string): Promise<true | string> {
    return new Promise<true | string>((resolve) => {
      let stdoutBuf = '';
      let stderrBuf = '';
      let settled = false;
      const child = spawn(binaryPath, ['--help', '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
      const finish = (result: true | string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        try { child.kill(); } catch { /* noop */ }
        resolve(result);
      };
      const timeout = setTimeout(() => finish('Verification timed out'), 10000);
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdoutBuf += chunk; });
      child.stderr.on('data', (chunk: string) => { stderrBuf += chunk; });
      child.on('error', (err) => finish(`Failed to spawn: ${err.message}`));
      child.on('close', (code) => {
        const firstLine = stdoutBuf.split(/\r?\n/).find(l => l.trim().length > 0) || '';
        try {
          const evt = JSON.parse(firstLine) as NDJsonEvent;
          if (evt.event === 'help' || evt.event === 'version') {
            finish(true);
            return;
          }
        } catch { /* not JSON */ }
        finish(stderrBuf.trim() || stdoutBuf.trim().split('\n').slice(0, 3).join('\n') || `Unexpected exit code ${String(code)}`);
      });
    });
  }

  async selectBinaryViaDialog(): Promise<string | null> {
    const filters: Electron.FileFilter[] =
      process.platform === 'win32'
        ? [{ name: 'Executable', extensions: ['exe'] }]
        : process.platform === 'darwin'
        ? [{ name: 'Application or Binary', extensions: ['app', ''] }]
        : [{ name: 'All Files', extensions: ['*'] }];

    const result = await dialog.showOpenDialog({
      title: 'Select AutoSlides Extractor binary',
      properties: ['openFile'],
      filters
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    let chosen = result.filePaths[0];
    // If user picked a .app bundle on macOS, descend into Contents/MacOS/AutoSlidesExtractor
    if (process.platform === 'darwin' && chosen.endsWith('.app')) {
      const inner = path.join(chosen, 'Contents', 'MacOS', 'AutoSlidesExtractor');
      if (fs.existsSync(inner)) chosen = inner;
    }
    return chosen;
  }

  isExtractionActive(extractionId: string): boolean {
    return this.jobs.has(extractionId);
  }

  /**
   * Cancel an extraction, whether or not its process has started. Before the
   * process exists the run ends at its next step without starting one; after,
   * the process gets SIGTERM. Asking twice is harmless. False when there is no
   * such extraction. Slides already written stay.
   */
  cancelExtraction(extractionId: string): boolean {
    const job = this.jobs.get(extractionId);
    if (!job) return false;
    job.cancelled = true;
    try {
      job.child?.kill('SIGTERM');
    } catch (err) {
      log.error('[QtExtractor] Failed to send SIGTERM:', err);
    }
    return true;
  }

  cancelAll(): void {
    for (const job of this.jobs.values()) {
      job.cancelled = true;
      try { job.child?.kill('SIGTERM'); } catch { /* noop */ }
    }
  }

  async runExtraction(
    extractionId: string,
    videoPath: string,
    outputDir: string,
    params: QtExtractorRunParams,
    handlers: QtExtractorEventHandlers
  ): Promise<{ slidesDir: string; slideCount: number }> {
    if (this.jobs.has(extractionId)) throw new Error(`Extraction ${extractionId} is already running`);
    const job: { cancelled: boolean; child: ChildProcess | null } = { cancelled: false, child: null };
    this.jobs.set(extractionId, job);
    try {
      return await this.runJob(job, videoPath, outputDir, params, handlers);
    } finally {
      this.jobs.delete(extractionId);
    }
  }

  private async runJob(
    job: { cancelled: boolean; child: ChildProcess | null },
    videoPath: string,
    outputDir: string,
    params: QtExtractorRunParams,
    handlers: QtExtractorEventHandlers
  ): Promise<{ slidesDir: string; slideCount: number }> {
    const stopIfCancelled = (): void => {
      if (!job.cancelled) return;
      handlers.onCancelled?.();
      throw new Error('cancelled');
    };
    const binary = this.resolveBinaryPath();
    if (!binary) throw new Error('AutoSlides Extractor binary is not configured.');
    if (!fs.existsSync(binary)) throw new Error(`AutoSlides Extractor binary not found at ${binary}`);
    if (!fs.existsSync(videoPath)) throw new Error(`Video file not found: ${videoPath}`);
    log.debug('Running AutoSlides Extractor executable:', binary);
    log.debug('AutoSlides Extractor input video:', videoPath);
    log.debug('AutoSlides Extractor output directory:', outputDir);

    await ensureWritableOutputDir(expandTilde(this.configService.getConfig().outputDirectory), outputDir);
    stopIfCancelled();

    // --compatible: Slide_*.png + no Qt-side post-process (Electron runs p-p).
    // --write-timeline only when binary is >= 2.0.0 (unknown flag aborts older builds).
    let writeTimeline = false;
    try {
      const status = await this.verifyBinary(binary);
      writeTimeline = qtSupportsWriteTimeline(status.version);
      if (!writeTimeline) {
        log.info(
          `Skipping --write-timeline (need >= 2.0.0; have ${status.version || 'unknown'})`
        );
      }
    } catch (error) {
      log.warn('Could not verify extractor version before spawn; omitting --write-timeline:', error);
    }
    // Cancelled while the version was being read: no process is started.
    stopIfCancelled();

    const args = [
      '--json',
      '--compatible',
      ...(writeTimeline ? ['--write-timeline'] : []),
      '--video', videoPath,
      '--output', outputDir,
      '--ssim-threshold', String(params.ssimThreshold),
      '--enable-downsampling', params.enableDownsampling ? 'true' : 'false',
      '--downsample-width', String(Math.round(params.downsampleWidth)),
      '--downsample-height', String(Math.round(params.downsampleHeight)),
      '--chunk-size', String(params.chunkSize ?? 100)
    ];

    return await new Promise<{ slidesDir: string; slideCount: number }>((resolve, reject) => {
      const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');

      const stdout = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
      const stderr = readline.createInterface({ input: child.stderr, crlfDelay: Infinity });

      let result: { slidesDir: string; slideCount: number } | null = null;
      let lastError: { category: string; message: string } | null = null;
      let cancelled = false;

      const handle = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let evt: NDJsonEvent;
        try {
          evt = JSON.parse(trimmed) as NDJsonEvent;
        } catch {
          log.warn('[QtExtractor] Non-JSON line:', trimmed);
          return;
        }
        switch (evt.event) {
          case 'frame_progress': {
            const percent = typeof evt.percent === 'number' ? evt.percent : 0;
            handlers.onProgress?.(Math.max(0, Math.min(100, percent)));
            break;
          }
          case 'slides_extracted': {
            const slidesDir = typeof evt.slidesDir === 'string' ? evt.slidesDir : '';
            const count = typeof evt.count === 'number' ? evt.count : 0;
            if (slidesDir) handlers.onSlidesExtracted?.(slidesDir, count);
            break;
          }
          case 'done': {
            const slidesDir = typeof evt.slidesDir === 'string' ? evt.slidesDir : '';
            const slideCount = typeof evt.slideCount === 'number' ? evt.slideCount : 0;
            result = { slidesDir, slideCount };
            break;
          }
          case 'error': {
            lastError = {
              category: typeof evt.category === 'string' ? evt.category : 'unknown',
              message: typeof evt.message === 'string' ? evt.message : 'Unknown error'
            };
            break;
          }
          case 'cancelled': {
            cancelled = true;
            break;
          }
          default:
            break;
        }
      };

      stdout.on('line', handle);
      stderr.on('line', handle);

      // Settle once. 'close' (not 'exit') is the finish line: it fires after
      // stdout and stderr have ended, so the last NDJSON line ("done") has been
      // read. 'exit' can come first while that line is still in the pipe.
      let finished = false;
      child.on('error', (err) => {
        if (finished) return;
        finished = true;
        reject(err);
      });

      child.on('close', (code) => {
        if (finished) return;
        finished = true;
        // A process killed outright (Windows, or one that does not handle the
        // signal) exits without saying "cancelled"; the request itself counts.
        if (cancelled || job.cancelled || code === 130 || code === 143) {
          handlers.onCancelled?.();
          reject(new Error('cancelled'));
          return;
        }
        if (result && code === 0) {
          handlers.onCompleted?.(result);
          resolve(result);
          return;
        }
        // The message alone: it is what the download row shows.
        const msg = lastError?.message || `AutoSlides Extractor exited with code ${code}`;
        log.error(`Extraction failed (${lastError?.category ?? 'no error event'}, code ${code}):`, msg);
        handlers.onError?.(msg, lastError?.category);
        reject(new Error(msg));
      });
    });
  }

  /**
   * Apply PNG-8 palette quantization in place over the Qt extractor's PNG output
   * when the user has enabled "Enable PNG Color Reduction". Files are already
   * named `Slide_*.png` under `--compatible` mode, so no rename is required.
   */
  async applyPngColorReduction(
    slidesDir: string,
    options: { onProgress?: (current: number, total: number) => void } = {}
  ): Promise<{ processed: number }> {
    if (!fs.existsSync(slidesDir)) {
      throw new Error(`Slides directory not found: ${slidesDir}`);
    }
    const entries = fs
      .readdirSync(slidesDir)
      .filter(f => f.startsWith('Slide_') && f.toLowerCase().endsWith('.png'))
      .sort();

    let processed = 0;
    const total = entries.length;

    for (let i = 0; i < entries.length; i++) {
      const file = entries[i];
      const filePath = path.join(slidesDir, file);
      try {
        const buffer = fs.readFileSync(filePath);
        const reduced = await sharpService.reducePngColors(new Uint8Array(buffer));
        if (reduced) {
          fs.writeFileSync(filePath, withPngCopyright(reduced));
          processed++;
        }
      } catch (err) {
        log.error(`[QtExtractor] Failed to reduce colors for ${file}:`, err);
      }
      options.onProgress?.(i + 1, total);
    }

    return { processed };
  }
}
