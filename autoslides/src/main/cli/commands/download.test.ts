import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeHome = vi.hoisted(() => ({ value: '' }));

vi.mock('../terminal', () => ({
  out: () => {},
  info: () => {},
  status: () => {},
  endStatusLine: () => {},
}));
vi.mock('../auth', () => ({
  readCredentials: () => ({ token: 'unused', source: 'none' }),
  announceCredentials: () => {},
}));
vi.mock('@main/infra/logger', () => ({
  createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
  setLoggerConsoleMode: () => {},
}));
vi.mock('@main/infra/pathUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@main/infra/pathUtils')>();
  return {
    ...actual,
    expandTilde: (p: string) => (fakeHome.value && p.startsWith('~') ? `${fakeHome.value}${p.slice(1)}` : actual.expandTilde(p)),
  };
});

import { downloadCommand } from './download';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-download-'));
  fakeHome.value = path.join(root, 'home');
  fs.mkdirSync(fakeHome.value);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fakeHome.value = '';
});

function makeContext(outputDirectory: string) {
  return {
    apiClient: {
      getSessionDownloadInfo: vi.fn(async () => ({
        session: {
          id: '1',
          session_id: '850101',
          video_id: '1',
          title: 'Session',
          main_url: 'https://example.invalid/camera.m3u8',
          vga_url: 'https://example.invalid/screen.m3u8',
          room_url: '',
          audio_url: '',
        },
        course: { id: '70101', title: 'Course' },
        audioUrl: '',
      })),
      getVideoAssets: vi.fn(async () => ({ audioUrl: '' })),
    },
    configService: { getConfig: () => ({ outputDirectory }) },
    m3u8DownloadService: { startDownload: vi.fn(), cancelDownload: vi.fn() },
    audioDownloadService: { startDownload: vi.fn(), cancelDownload: vi.fn() },
    onInterrupt: () => () => {},
  };
}

const input = (options: Record<string, unknown>) => ({ program: 'yhdl', positionals: ['850101'], options, json: true }) as never;

describe('yhdl download output folders', () => {
  it('expands ~ in --output and does not create it during --dry-run', async () => {
    const result = await downloadCommand.run!(input({ output: '~/lectures', 'dry-run': true }), makeContext(root) as never);
    const expectedDir = path.join(fakeHome.value, 'lectures');
    const data = result.data as { output_dir: string; items: Array<Record<string, unknown>> };
    expect(data.output_dir).toBe(expectedDir);
    expect(data.items[0]).toMatchObject({ status: 'planned', path: path.join(expectedDir, 'screen_Course_Session__c70101s850101.mp4') });
    expect(fs.existsSync(expectedDir)).toBe(false);
  });

  it('expands ~ in the configured output folder', async () => {
    const dir = path.join(fakeHome.value, 'configured');
    fs.mkdirSync(dir);
    const result = await downloadCommand.run!(input({ 'dry-run': true }), makeContext('~/configured') as never);
    const data = result.data as { output_dir: string };
    expect(data.output_dir).toBe(dir);
  });
});
