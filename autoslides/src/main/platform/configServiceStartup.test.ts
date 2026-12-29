// What ConfigService does at launch with a hand-edited or damaged config:
// every stored value is repaired before the start-up steps that act on it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// `data` is autoslides-config.json, `courses` autoslides-courses.json.
const disk = vi.hoisted(() => ({ data: {} as Record<string, unknown>, courses: {} as Record<string, unknown>, failCourses: false }));
const effects = vi.hoisted(() => ({ outputDirs: [] as unknown[], themes: [] as unknown[] }));

vi.mock('electron-store', () => ({
  default: class {
    path: string;
    private readonly file: 'data' | 'courses';
    constructor(options: { name: string; defaults?: Record<string, unknown> }) {
      this.path = `/fake/${options.name}.json`;
      this.file = options.name === 'autoslides-courses' ? 'courses' : 'data';
      disk[this.file] = { ...structuredClone(options.defaults ?? {}), ...disk[this.file] };
    }
    get store() { return disk[this.file]; }
    set store(value: Record<string, unknown>) { disk[this.file] = value; }
    get(key: string) { return disk[this.file][key]; }
    set(key: string | Record<string, unknown>, value?: unknown) {
      if (this.file === 'courses' && disk.failCourses) throw new Error('disk full');
      Object.assign(disk[this.file], structuredClone(typeof key === 'string' ? { [key]: value } : key));
    }
    has(key: string) { return key in disk[this.file]; }
    delete(key: string) { delete disk[this.file][key]; }
  },
}));
vi.mock('electron', () => ({ app: { getPath: () => '/fake', isPackaged: false }, dialog: {}, nativeTheme: { themeSource: 'system', shouldUseDarkColors: false, on() {} } }));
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
import { defaultConfig } from './config/defaults';

beforeEach(() => {
  disk.data = {};
  disk.courses = {};
  disk.failCourses = false;
  effects.outputDirs = [];
  effects.themes = [];
});

describe('ConfigService at launch', () => {
  it('repairs the output folder before creating it', () => {
    disk.data = { outputDirectory: 42 };
    new ConfigService();
    expect(effects.outputDirs).toEqual([defaultConfig.outputDirectory]);
  });

  it('repairs the theme before applying it', () => {
    disk.data = { themeMode: ['dark'] };
    new ConfigService();
    expect(effects.themes).toEqual([defaultConfig.themeMode]);
  });

  it('moves a legacy sign-in into the account list even when the list was damaged', () => {
    disk.data = { accounts: 'oops', authToken: '0123456789abcdef0123456789abcdef', userDisplayName: 'Student' };
    const config = new ConfigService();
    const accounts = disk.data.accounts as Array<{ token: string; displayName: string }>;
    expect(Array.isArray(accounts)).toBe(true);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ token: '0123456789abcdef0123456789abcdef', displayName: 'Student' });
    expect(config.getAuthToken()).toBe('0123456789abcdef0123456789abcdef');
  });

  it('keeps a migrated sign-in whose old names were damaged', () => {
    disk.data = { authToken: 'c'.repeat(32), userDisplayName: 7 };
    new ConfigService();
    expect(disk.data.accounts).toMatchObject([{ token: 'c'.repeat(32), displayName: '' }]);
  });

  it('disables a retired Yanhekt watch-notes opt-in and drops retired cloud keys', () => {
    disk.data = {
      watchNotesEnabled: true,
      watchNotesProvider: 'yanhekt',
      cloudStorageInitializedUsers: ['fixture'],
      cloudAutoSyncMode: 'reviewed',
      cloudAutoResyncMode: 'edited',
      cloudShareEmbedTimeline: false,
    };
    const config = new ConfigService().getConfig();
    expect(config).toMatchObject({ watchNotesEnabled: false, watchNotesProvider: 'off' });
    for (const key of ['cloudStorageInitializedUsers', 'cloudAutoSyncMode', 'cloudAutoResyncMode', 'cloudShareEmbedTimeline']) {
      expect(config).not.toHaveProperty(key);
      expect(disk.data).not.toHaveProperty(key);
    }
  });

  it('does not inherit an opt-in from the legacy Yanhekt sync flag', () => {
    disk.data = { cloudWatchSyncEnabled: true };
    const config = new ConfigService().getConfig();
    expect(config).toMatchObject({ watchNotesEnabled: false, watchNotesProvider: 'off' });
    expect(disk.data).not.toHaveProperty('cloudWatchSyncEnabled');
  });

  it.each(['obsidian', 'notion'] as const)('preserves an existing %s destination and opt-in', (provider) => {
    disk.data = { watchNotesEnabled: true, watchNotesProvider: provider };
    const service = new ConfigService();
    service.setWatchNotes({ enabled: false, provider: 'yanhekt' as typeof provider });
    expect(service.getConfig()).toMatchObject({ watchNotesEnabled: true, watchNotesProvider: provider });
  });

  it('starts a new install with no notes provider, and keeps Off once chosen', () => {
    disk.data = {};
    const service = new ConfigService();
    expect(service.getConfig()).toMatchObject({ watchNotesEnabled: false, watchNotesProvider: 'off' });
    service.setWatchNotes({ enabled: true, provider: 'notion' });
    service.setWatchNotes({ provider: 'off' });
    expect(service.getConfig()).toMatchObject({ watchNotesEnabled: true, watchNotesProvider: 'off' });
  });

  it('leaves a sound account list alone', () => {
    const accounts = [{ badge: '0000000001', nickname: 'n', displayName: 'd', token: 'a'.repeat(32), addedAt: 1, lastUsedAt: 1 }];
    disk.data = { accounts, authToken: 'b'.repeat(32) };
    new ConfigService();
    expect(disk.data.accounts).toEqual(accounts);
  });
});

describe('course lists file', () => {
  const ME = 'S0001';
  const playlist = (id: string) => ({ id, name: '数学', owner: ME, courses: [{ id: '101', title: '泛函分析', position: 1024 }] });
  const base = { lists: [] };

  it('keeps playlists and their sync record out of the config file', () => {
    const service = new ConfigService();
    expect(disk.courses).toEqual({});
    service.setCoursePlaylists([playlist('tk0001abc')]);
    service.setPlaylistSyncBase(ME, base);
    expect(service.getConfig().coursePlaylists).toEqual([playlist('tk0001abc')]);
    expect(disk.courses).toEqual({ coursePlaylists: [playlist('tk0001abc')], playlistSyncBase: { [ME]: base } });
    expect(disk.data).not.toHaveProperty('coursePlaylists');
    expect(disk.data).not.toHaveProperty('playlistSyncBase');
  });

  it('a repair that drops a playlist drops the sync record, so it is not deleted elsewhere', () => {
    disk.courses = { coursePlaylists: [playlist('tk0001abc'), { id: 7 }], playlistSyncBase: { [ME]: base } };
    const service = new ConfigService();
    expect(service.getCoursePlaylists()).toEqual([playlist('tk0001abc')]);
    expect(service.getPlaylistSyncBase(ME)).toBeNull();
  });

  it('forgetting an account clears its playlists only', () => {
    const service = new ConfigService();
    service.setCoursePlaylists([playlist('tk0001abc'), { ...playlist('tk0002abc'), owner: 'S0002' }]);
    service.setPlaylistSyncBase(ME, base);
    service.removeAccount(ME);
    expect(service.getCoursePlaylists().map((p) => p.owner)).toEqual(['S0002']);
    expect(service.getPlaylistSyncBase(ME)).toBeNull();
  });

  const pin = (id: string, title = '课程') => ({ id, title, owner: ME });
  const row = (id: string) => ({ id, title: '课程', owner: ME, school_year: '2026-2027', semester: '1' });
  const old = () => ({
    outputDirectory: '/fake/out',
    authToken: 'a'.repeat(32),
    pinnedRecordedCourses: [pin('101')],
    enrolledCourses: [row('201')],
    pinSyncBase: { [ME]: { yanhekt: ['101'], yanhe2: null } },
    enrolledSync: { [ME]: { aitaReadAt: 5, aitaReadTerm: '', twins: {} } },
  });
  const LISTS = ['pinnedRecordedCourses', 'enrolledCourses', 'pinSyncBase', 'enrolledSync'];

  it('moves pins, enrolled courses and their records out of the config file, and nothing else', () => {
    const { outputDirectory, authToken, ...lists } = old();
    disk.data = old();
    const service = new ConfigService();
    expect(disk.courses).toEqual(lists);
    for (const key of LISTS) expect(disk.data).not.toHaveProperty(key);
    expect(disk.data).toMatchObject({ outputDirectory, authToken });
    expect(service.getPinnedRecordedCourses()).toEqual([pin('101')]);
    expect(service.getConfig().enrolledCourses).toEqual([row('201')]);

    const after = structuredClone(disk);
    new ConfigService();
    expect(disk).toEqual(after);
  });

  it('a command-line run moves nothing and reads the lists where they are', () => {
    disk.data = old();
    const service = new ConfigService({ moveCourseLists: false });
    expect(service.getEnrolledCourses()).toEqual([row('201')]);
    expect(service.getPinSyncBase(ME)).toMatchObject({ yanhekt: ['101'] });
    expect(disk.courses).toEqual({});
    expect(disk.data).toMatchObject(old());
  });

  it('after an older version ran, adds its entries and keeps what is here', () => {
    disk.courses = { pinnedRecordedCourses: [pin('101', '这里')], pinSyncBase: { [ME]: { yanhekt: ['101'], yanhe2: null } } };
    disk.data = {
      pinnedRecordedCourses: [pin('101', '旧'), pin('102')],
      enrolledCourses: [],
      pinSyncBase: { [ME]: { yanhekt: ['102'], yanhe2: null }, S0002: { yanhekt: null, yanhe2: null } },
    };
    const service = new ConfigService();
    expect(service.getPinnedRecordedCourses()).toEqual([pin('101', '这里'), pin('102')]);
    expect(service.getPinSyncBase(ME)?.yanhekt).toEqual(['101']);
    expect(service.getPinSyncBase('S0002')).not.toBeNull();
    expect(disk.data).not.toHaveProperty('pinnedRecordedCourses');
  });

  it('keeps the lists in the config file when the new file cannot be written', () => {
    disk.data = old();
    disk.failCourses = true;
    const service = new ConfigService();
    expect(disk.data).toMatchObject(old());
    expect(service.getPinnedRecordedCourses()).toEqual([pin('101')]);
  });
});
