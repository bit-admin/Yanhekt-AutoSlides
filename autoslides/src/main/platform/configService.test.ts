import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
const effects = vi.hoisted(() => ({ outputDirs: [] as unknown[], themes: [] as unknown[] }));

vi.mock('electron-store', () => ({
  default: class {
    path = '/fake/autoslides-config.json';
    constructor(options: { defaults: Record<string, unknown> }) {
      disk.data = { ...structuredClone(options.defaults), ...disk.data };
    }
    get store() { return disk.data; }
    set store(value: Record<string, unknown>) { disk.data = value; }
    get(key: string) { return disk.data[key]; }
    set(key: string, value: unknown) { disk.data[key] = value; }
    has(key: string) { return key in disk.data; }
    delete(key: string) { delete disk.data[key]; }
  },
}));
vi.mock('electron', () => ({
  app: { getPath: () => '/fake', isPackaged: false },
  dialog: {},
  nativeTheme: { themeSource: 'system', shouldUseDarkColors: false, on() {} },
}));
vi.mock('./themeService', () => ({
  ThemeService: class {
    setTheme(mode: unknown) { effects.themes.push(mode); }
    isDarkMode() { return false; }
  },
}));
vi.mock('@main/infra/outputDir', () => ({ ensureOutputDirSync: (dir: unknown) => (effects.outputDirs.push(dir), 'exists') }));
vi.mock('@main/infra/copyrightNoticeFile', () => ({ ensureCopyrightNoticeSync: () => {} }));
vi.mock('./config/schemaFile', () => ({ installConfigSchema: () => {} }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }));

import { ConfigService } from './configService';

beforeEach(() => {
  disk.data = {};
  effects.outputDirs = [];
  effects.themes = [];
});

describe('ConfigService pHash threshold', () => {
  it('keeps a stored zero instead of falling back to the default', () => {
    const service = new ConfigService();
    service.setPHashThreshold(0);
    expect(service.getPHashThreshold()).toBe(0);
    service.setPHashThreshold(256);
    expect(service.getPHashThreshold()).toBe(256);
  });
});
