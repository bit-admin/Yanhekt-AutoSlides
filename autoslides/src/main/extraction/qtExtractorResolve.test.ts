import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ dialog: {} }));
vi.mock('@main/infra/sharpService', () => ({ sharpService: {} }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }));

import { QtExtractorService } from './qtExtractorService';
import type { ConfigService } from '@main/platform/configService';

let root: string;
let helperExe: string | null;
let binaryPath: string;

const make = () => new QtExtractorService(
  { getQtExtractorConfig: () => ({ binaryPath }) } as unknown as ConfigService,
  {
    installedExecutable: () => helperExe,
    isHelperPath: (candidate: string) => candidate.startsWith(path.join(root, 'helper') + path.sep),
  },
);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'qt-resolve-'));
  const exe = path.join(root, 'helper', '2.2.0', 'AutoSlidesExtractorHelper');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, '');
  helperExe = exe;
  binaryPath = '';
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('QtExtractorService binary resolution', () => {
  it('uses the helper when no path is set, before any desktop app location', () => {
    expect(make().resolveBinaryPath()).toBe(helperExe);
  });

  it('uses a path the user set over the helper', () => {
    binaryPath = path.join(root, 'picked');
    fs.writeFileSync(binaryPath, '');
    expect(make().resolveBinaryPath()).toBe(binaryPath);
  });

  it('falls back to the helper when the set path is gone', () => {
    binaryPath = path.join(root, 'gone');
    expect(make().resolveBinaryPath()).toBe(helperExe);
  });

  it('names where a path comes from', () => {
    const service = make();
    expect(service.sourceOf(helperExe as string)).toBe('helper');
    expect(service.sourceOf(path.join(root, 'picked'))).toBe('custom');
    if (process.platform === 'darwin') {
      expect(service.sourceOf('/Applications/AutoSlides Extractor.app/Contents/MacOS/AutoSlidesExtractor')).toBe('app');
    }
  });
});
