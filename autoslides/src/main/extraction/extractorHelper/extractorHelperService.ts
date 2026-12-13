import { app } from 'electron';
import { execFile } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { FileDownloadService, checkDownloadRedirect, type DownloadProgress } from '@main/infra/fileDownloadService';
import { httpClient } from '@main/infra/http';
import { createLogger } from '@main/infra/logger';
import {
  HELPER_MANIFEST_URL,
  parseHelperCurrent,
  parseHelperManifest,
  isContainedRelativePath,
  type HelperCurrent,
  type HelperRelease,
  type ManifestResult,
} from './manifest';
import { probeExtractorVersion } from './versionProbe';

const log = createLogger('ExtractorHelper');
const execFileAsync = promisify(execFile);

const CURRENT_FILE = 'current.json';
const USER_AGENT = 'AutoSlides-ExtractorHelper';

export interface HelperInstallProgress extends DownloadProgress {
  phase: 'download' | 'install';
}

export interface HelperInstallResult {
  version: string;
  executablePath: string;
}

/** SHA-256 of a file, lowercase hex. */
export async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * AutoSlides Extractor Helper, kept by this app in
 * `userData/extractor-helper/`:
 *
 *   current.json        {"version":"2.2.0","executable":"AutoSlidesExtractorHelper/…"}
 *   2.2.0/              the unpacked archive of that version
 *
 * A new version is unpacked and checked in a hidden folder beside the others,
 * renamed to its version, and only then named in `current.json`. An
 * extraction already running keeps its old folder; old folders are removed at
 * the next launch (`prune`), when nothing can be running from them.
 */
export class ExtractorHelperService extends FileDownloadService {
  readonly root: string;
  /** The build last offered to the renderer; the only one `install` acts on. */
  private offered: HelperRelease | null = null;
  private installing = false;

  constructor(root: string = path.join(app.getPath('userData'), 'extractor-helper')) {
    super({ userAgent: USER_AGENT, timeoutMs: 60000 });
    this.root = root;
  }

  // ---- installed copy ----

  private readCurrent(): HelperCurrent | null {
    try {
      return parseHelperCurrent(JSON.parse(fs.readFileSync(path.join(this.root, CURRENT_FILE), 'utf8')));
    } catch {
      return null;
    }
  }

  private executableIn(versionDir: string, executable: string): string {
    return path.join(versionDir, ...executable.split('/'));
  }

  /** The installed helper's executable, or null when there is none on disk. */
  installedExecutable(): string | null {
    const current = this.readCurrent();
    if (!current) return null;
    const executable = this.executableIn(path.join(this.root, current.version), current.executable);
    return fs.existsSync(executable) ? executable : null;
  }

  installedVersion(): string | null {
    return this.installedExecutable() ? this.readCurrent()?.version ?? null : null;
  }

  /** True for a path inside the helper's folder. */
  isHelperPath(candidate: string): boolean {
    if (!candidate) return false;
    const relative = path.relative(this.root, path.resolve(candidate));
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  }

  /**
   * Removes every version folder except the current one, and anything left by
   * an install that did not finish. Run at launch, before any extraction.
   */
  prune(): void {
    if (!fs.existsSync(this.root)) return;
    const keep = this.readCurrent()?.version;
    for (const name of fs.readdirSync(this.root)) {
      if (name === CURRENT_FILE || (keep && name === keep)) continue;
      try {
        fs.rmSync(path.join(this.root, name), { recursive: true, force: true });
      } catch (error) {
        // Windows keeps a file that is open; the next launch tries again.
        log.warn('Could not remove an old helper folder:', name, error);
      }
    }
  }

  // ---- latest release ----

  private async getManifest(url: string): Promise<unknown> {
    const response = await httpClient.get<unknown>(url, {
      responseType: 'text',
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      timeout: 15000,
      maxRedirects: 10,
      beforeRedirect: checkDownloadRedirect,
      validateStatus: () => true,
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  }

  /**
   * Reads the newest published manifest, from GitHub and then its proxy copy,
   * and remembers this platform's build as the one `install` may fetch.
   */
  async fetchLatest(): Promise<ManifestResult> {
    let raw: unknown;
    try {
      raw = await this.getManifest(HELPER_MANIFEST_URL);
    } catch (direct) {
      log.debug('Helper manifest from GitHub failed, trying the proxy:', direct);
      try {
        raw = await this.getManifest(FileDownloadService.getProxyUrl(HELPER_MANIFEST_URL));
      } catch (proxied) {
        const message = proxied instanceof Error ? proxied.message : String(proxied);
        return { ok: false, error: message };
      }
    }
    const result = parseHelperManifest(raw);
    this.offered = result.ok ? result.release : null;
    if (!result.ok) log.warn('Helper manifest not usable:', result.unsupported ? 'no build for this platform' : result.error);
    return result;
  }

  // ---- install ----

  isInstalling(): boolean {
    return this.installing;
  }

  /**
   * Installs the offered build and makes it current. `viaProxy` fetches the
   * archive through the proxy; its size and SHA-256 must still be the
   * manifest's. When that version is already unpacked and runs, nothing is
   * downloaded.
   */
  async install(viaProxy: boolean, onProgress: (progress: HelperInstallProgress) => void): Promise<HelperInstallResult> {
    const release = this.offered;
    if (!release) throw new Error('No AutoSlides Extractor Helper build has been offered for this platform');
    if (this.installing) throw new Error('AutoSlides Extractor Helper is already being installed');
    this.installing = true;
    try {
      await fs.promises.mkdir(this.root, { recursive: true });
      const versionDir = path.join(this.root, release.version);
      const existing = this.executableIn(versionDir, release.executable);
      if (fs.existsSync(existing) && await this.checkRuns(existing, release)) {
        await this.writeCurrent(release);
        return { version: release.version, executablePath: existing };
      }

      const url = viaProxy ? FileDownloadService.getProxyUrl(release.url) : release.url;
      const archive = await this.downloadFile(url, release.file, (p) => onProgress({ phase: 'download', ...p }));
      try {
        onProgress({ phase: 'install', downloaded: release.size, total: release.size, percent: 100 });
        await this.checkArchive(archive, release);
        const staged = await this.unpack(archive, release);
        await this.moveIntoPlace(staged, versionDir);
        await this.writeCurrent(release);
        log.info('AutoSlides Extractor Helper installed:', release.version);
        return { version: release.version, executablePath: this.executableIn(versionDir, release.executable) };
      } finally {
        await fs.promises.rm(archive, { force: true });
      }
    } finally {
      this.installing = false;
    }
  }

  private async checkArchive(archive: string, release: HelperRelease): Promise<void> {
    const { size } = await fs.promises.stat(archive);
    if (size !== release.size) throw new Error(`The download is ${size} bytes, the manifest lists ${release.size}`);
    const digest = await sha256File(archive);
    if (digest !== release.sha256) throw new Error('The download does not match the SHA-256 in the manifest');
  }

  /** Unpacks into a hidden folder and checks that the executable runs. Returns that folder. */
  private async unpack(archive: string, release: HelperRelease): Promise<string> {
    const staged = path.join(this.root, `.partial-${release.version}-${process.pid}-${Date.now()}`);
    await fs.promises.mkdir(staged, { recursive: true });
    try {
      // bsdtar (macOS, and Windows 10+ as System32\tar.exe, which also reads
      // zip) and GNU tar both refuse `..` and absolute member names.
      if (process.platform === 'win32') {
        const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
        await execFileAsync(tar, ['-xf', archive, '-C', staged], { windowsHide: true });
      } else {
        await execFileAsync(process.platform === 'darwin' ? '/usr/bin/tar' : 'tar', ['-xzf', archive, '-C', staged]);
      }
      if (!isContainedRelativePath(release.executable)) throw new Error('Bad executable path');
      const executable = this.executableIn(staged, release.executable);
      const real = await fs.promises.realpath(executable).catch(() => '');
      const realRoot = await fs.promises.realpath(staged);
      if (!real || path.relative(realRoot, real).startsWith('..')) {
        throw new Error('The archive does not contain the helper executable');
      }
      if (process.platform === 'darwin') {
        // A file this app writes is not normally quarantined; clear it in case.
        await execFileAsync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', staged]).catch(() => undefined);
      } else if (process.platform === 'linux') {
        await fs.promises.chmod(executable, 0o755);
      }
      if (!await this.checkRuns(executable, release)) {
        throw new Error('The unpacked helper did not report the expected version');
      }
      return staged;
    } catch (error) {
      await fs.promises.rm(staged, { recursive: true, force: true });
      throw error;
    }
  }

  private async checkRuns(executable: string, release: HelperRelease): Promise<boolean> {
    // The first run of a new binary on macOS can take a while (assessment).
    const probe = await probeExtractorVersion(executable, 30000);
    if (!probe.ok) {
      log.warn('Helper check failed:', probe.error);
      return false;
    }
    if (probe.version !== release.version || probe.schema !== release.cliSchemaVersion) {
      log.warn('Helper reports', probe.version, `v${String(probe.schema)}`, 'expected', release.version, `v${release.cliSchemaVersion}`);
      return false;
    }
    return true;
  }

  private async moveIntoPlace(staged: string, versionDir: string): Promise<void> {
    if (fs.existsSync(versionDir)) {
      // A broken copy of the same version: move it aside for `prune`.
      const aside = path.join(this.root, `.old-${path.basename(versionDir)}-${Date.now()}`);
      try {
        await fs.promises.rename(versionDir, aside);
      } catch (error) {
        await fs.promises.rm(staged, { recursive: true, force: true });
        throw new Error(`Could not replace the installed helper (is an extraction running?): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
    await fs.promises.rename(staged, versionDir);
  }

  private async writeCurrent(release: HelperRelease): Promise<void> {
    const record: HelperCurrent = { version: release.version, executable: release.executable };
    const target = path.join(this.root, CURRENT_FILE);
    const temp = `${target}.${process.pid}.tmp`;
    await fs.promises.writeFile(temp, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    await fs.promises.rename(temp, target);
  }
}
