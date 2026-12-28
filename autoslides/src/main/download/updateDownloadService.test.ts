import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: (name: string) => {
      if (name !== 'userData') throw new Error(`unexpected getPath ${name}`);
      return env.userData;
    },
    getVersion: () => '5.3.0',
  },
  shell: { trashItem: vi.fn(async () => {}), openPath: vi.fn(async () => '') },
}));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }));

import { UpdateDownloadService } from './updateDownloadService';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'update-old-'));
  env.userData = root;
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('UpdateDownloadService.findOldUpdates', () => {
  it('only reports installers older than the running version', () => {
    const service = new UpdateDownloadService();
    const dir = service.getUpdatesPath();
    for (const name of [
      'AutoSlides-Setup-5.2.0-Windows-x64.exe',
      'AutoSlides-Setup-5.3.0-Windows-x64.exe',
      'AutoSlides-Setup-5.4.0-Windows-x64.exe',
    ]) {
      fs.writeFileSync(path.join(dir, name), 'x');
    }
    expect(service.findOldUpdates('5.3.0')).toEqual(['AutoSlides-Setup-5.2.0-Windows-x64.exe']);
  });
});
