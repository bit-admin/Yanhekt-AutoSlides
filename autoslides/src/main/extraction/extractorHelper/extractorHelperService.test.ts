import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dirs = vi.hoisted(() => ({ userData: '' }));
const http = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('electron', () => ({
  app: { getPath: () => dirs.userData },
  shell: { openPath: vi.fn(async () => '') },
}));
vi.mock('@main/infra/http', () => ({ httpClient: http, isHttpError: () => false }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }));

import { ExtractorHelperService, sha256File } from './extractorHelperService';
import { helperPlatformKey } from './manifest';

const EXECUTABLE = 'AutoSlidesExtractorHelper/AutoSlidesExtractorHelper';

/** A tar.gz whose "helper" is a shell script answering `--version --json`. */
function makeArchive(root: string, version: string, reportedVersion = version): string {
  const src = path.join(root, `src-${version}-${reportedVersion}`);
  fs.mkdirSync(path.join(src, 'AutoSlidesExtractorHelper'), { recursive: true });
  const exe = path.join(src, ...EXECUTABLE.split('/'));
  fs.writeFileSync(exe, `#!/bin/sh\necho '{"appVersion":"${reportedVersion}","event":"version","v":1}'\n`);
  fs.chmodSync(exe, 0o755);
  const archive = path.join(root, `AutoSlidesExtractorHelper-${version}-test.tar.gz`);
  execFileSync('tar', ['-czf', archive, '-C', src, 'AutoSlidesExtractorHelper']);
  return archive;
}

async function manifestFor(archive: string, version: string) {
  return {
    schemaVersion: 1,
    name: 'AutoSlidesExtractorHelper',
    version,
    tag: `v${version}`,
    cliSchemaVersion: 1,
    platforms: {
      [helperPlatformKey()]: {
        file: path.basename(archive),
        url: `https://github.com/bit-admin/AutoSlides-Extractor/releases/download/v${version}/${path.basename(archive)}`,
        size: fs.statSync(archive).size,
        sha256: await sha256File(archive),
        format: 'tar.gz',
        executable: EXECUTABLE,
      },
    },
  };
}

describe.skipIf(process.platform === 'win32')('ExtractorHelperService', () => {
  let root: string;
  let service: ExtractorHelperService;

  const offer = async (archive: string, version: string, patch: Record<string, unknown> = {}) => {
    const manifest = await manifestFor(archive, version);
    Object.assign(manifest.platforms[helperPlatformKey()], patch);
    http.get.mockResolvedValueOnce({ status: 200, data: JSON.stringify(manifest) });
    const result = await service.fetchLatest();
    expect(result.ok).toBe(true);
    // Stand in for the network: "download" the local archive.
    vi.spyOn(service, 'downloadFile').mockImplementation(async (_url, filename) => {
      const target = path.join(service.getUpdatesPath(), filename);
      fs.copyFileSync(archive, target);
      return target;
    });
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'extractor-helper-'));
    dirs.userData = path.join(root, 'userData');
    service = new ExtractorHelperService();
    http.get.mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('installs, checks and switches to a new version, keeping the old folder until prune', async () => {
    await offer(makeArchive(root, '2.2.0'), '2.2.0');
    const first = await service.install(false, () => {});
    expect(first.version).toBe('2.2.0');
    expect(service.installedExecutable()).toBe(first.executablePath);
    expect(service.isHelperPath(first.executablePath)).toBe(true);
    // The archive is not kept.
    expect(fs.readdirSync(service.getUpdatesPath())).toEqual([]);

    await offer(makeArchive(root, '2.3.0'), '2.3.0');
    const second = await service.install(true, () => {});
    expect(service.installedVersion()).toBe('2.3.0');
    expect(fs.existsSync(first.executablePath)).toBe(true);

    service.prune();
    expect(fs.existsSync(first.executablePath)).toBe(false);
    expect(fs.existsSync(second.executablePath)).toBe(true);
  });

  it('fetches the proxy copy when asked', async () => {
    await offer(makeArchive(root, '2.2.0'), '2.2.0');
    await service.install(true, () => {});
    expect(vi.mocked(service.downloadFile).mock.calls[0][0]).toMatch(/^https:\/\/gh-proxy\.org\/https:\/\/github\.com\//);
  });

  it('refuses an archive whose SHA-256 differs from the manifest', async () => {
    await offer(makeArchive(root, '2.2.0'), '2.2.0', { sha256: '0'.repeat(64) });
    await expect(service.install(false, () => {})).rejects.toThrow(/SHA-256/);
    expect(service.installedExecutable()).toBeNull();
    expect(fs.readdirSync(service.root).filter((n) => !n.startsWith('.'))).toEqual([]);
  });

  it('refuses a helper that reports another version, and leaves the current one in place', async () => {
    await offer(makeArchive(root, '2.2.0'), '2.2.0');
    await service.install(false, () => {});
    await offer(makeArchive(root, '2.3.0', '2.2.9'), '2.3.0');
    await expect(service.install(false, () => {})).rejects.toThrow(/expected version/);
    expect(service.installedVersion()).toBe('2.2.0');
    expect(fs.readdirSync(service.root).some((n) => n.startsWith('.partial'))).toBe(false);
  });

  it('reuses a working copy of the offered version without downloading', async () => {
    const archive = makeArchive(root, '2.2.0');
    await offer(archive, '2.2.0');
    await service.install(false, () => {});
    fs.rmSync(path.join(service.root, 'current.json'));
    expect(service.installedExecutable()).toBeNull();
    await offer(archive, '2.2.0');
    vi.mocked(service.downloadFile).mockClear();
    await service.install(false, () => {});
    expect(service.downloadFile).not.toHaveBeenCalled();
    expect(service.installedVersion()).toBe('2.2.0');
  });

  it('installs nothing that was not offered', async () => {
    await expect(service.install(false, () => {})).rejects.toThrow(/offered/);
  });

  it('falls back to the proxy for the manifest', async () => {
    const archive = makeArchive(root, '2.2.0');
    http.get
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce({ status: 200, data: JSON.stringify(await manifestFor(archive, '2.2.0')) });
    expect((await service.fetchLatest()).ok).toBe(true);
    expect(http.get.mock.calls[1][0]).toBe(
      'https://gh-proxy.org/https://github.com/bit-admin/AutoSlides-Extractor/releases/latest/download/AutoSlidesExtractorHelper-manifest.json',
    );
  });
});
