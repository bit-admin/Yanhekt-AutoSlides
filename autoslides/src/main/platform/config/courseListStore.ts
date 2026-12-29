/**
 * The account's course lists, in `autoslides-courses.json` beside the config.
 *
 * They are large next to the settings and change in the background, so they
 * have their own file. **A list and its sync record always live in this same
 * file**: a record that outlived its list would read as "everything was
 * removed here", and the next sync would remove it everywhere. With both gone,
 * the next sync is a first one and brings the lists back.
 */
import ElectronStore from 'electron-store';
import { createLogger } from '@main/infra/logger';
import { defaultConfig } from './defaults';
import { repairStoredConfig } from './repair';

const log = createLogger('CourseListStore');

export const COURSE_LIST_FILE = 'autoslides-courses';

/** `AppConfig` lists kept here instead of in the config file. */
export const COURSE_LIST_KEYS = ['pinnedRecordedCourses', 'enrolledCourses', 'coursePlaylists'] as const;

/** Each list's sync record. */
const RECORD_OF: Record<string, string> = {
  pinnedRecordedCourses: 'pinSyncBase',
  enrolledCourses: 'enrolledSync',
  coursePlaylists: 'playlistSyncBase',
};

/** What versions before this file kept in the config file. */
const MOVED_LISTS = ['pinnedRecordedCourses', 'enrolledCourses'] as const;
const MOVED_RECORDS = ['pinSyncBase', 'enrolledSync'] as const;
const MOVED_KEYS: readonly string[] = [...MOVED_LISTS, ...MOVED_RECORDS];

/** The defaults of the config file: without the lists kept here. */
export function configFileDefaults(): Partial<typeof defaultConfig> {
  const defaults: Partial<typeof defaultConfig> = { ...defaultConfig };
  for (const key of COURSE_LIST_KEYS) delete defaults[key];
  return defaults;
}

export class CourseListStore {
  // Like ConfigService: electron-store's type definitions are incorrect.
  private readonly store: any;

  /**
   * `config` is the config file's store. A command-line run passes
   * `move: false`: it may start while an older app is still running (an update
   * waiting for its restart), whose lists must not be taken from under it.
   * Until the app has moved them, they are read where they are.
   */
  constructor(private readonly config: any, { move }: { move: boolean }) {
    // No defaults, so opening it writes nothing. A damaged file starts empty
    // instead of stopping the app; the lists come back with the next sync.
    this.store = new ElectronStore({ name: COURSE_LIST_FILE, clearInvalidConfig: true });
    this.repair();
    if (move) this.moveFromConfig();
  }

  get(key: string): unknown {
    if (!this.store.has(key) && MOVED_KEYS.includes(key)) return this.config.get(key);
    return this.store.get(key);
  }

  set(key: string, value: unknown): void {
    this.store.set(key, value);
  }

  /** Drops entries of the wrong type, and the sync record of a list that lost any. */
  private repair(): void {
    try {
      const repairs = repairStoredConfig(this.store, defaultConfig);
      for (const r of repairs) {
        log.warn(`Repaired invalid course list value at ${r.path} (${r.action})`);
        const record = RECORD_OF[r.path.split('/')[0]];
        if (record && this.store.has(record)) this.store.delete(record);
      }
    } catch (error) {
      log.warn('Course list repair failed; continuing with the stored values', error);
    }
  }

  /**
   * Moves the lists out of the config file: written here in one go, read back,
   * and only then removed there. Lists already here mean an older version ran
   * since (a downgrade, or the installed app beside a dev build): its entries
   * are added, and what is here wins, records included. Nothing is removed for
   * being absent there; the next sync settles that against the sites.
   */
  private moveFromConfig(): void {
    try {
      const old: Record<string, unknown> = {};
      for (const key of MOVED_KEYS) if (this.config.has(key)) old[key] = this.config.get(key);
      if (!Object.keys(old).length) return;

      const next: Record<string, unknown> = {};
      for (const key of MOVED_LISTS) if (key in old) next[key] = joinRows(this.store.get(key), old[key]);
      for (const key of MOVED_RECORDS) if (key in old) next[key] = { ...recordOf(old[key]), ...recordOf(this.store.get(key)) };
      this.store.set(next);
      for (const [key, value] of Object.entries(next)) {
        if (JSON.stringify(this.store.get(key)) !== JSON.stringify(value)) throw new Error(`${key} did not read back`);
      }

      const rest = { ...this.config.store };
      for (const key of MOVED_KEYS) delete rest[key];
      this.config.store = rest;
      log.info('Moved the course lists to their own file');
    } catch (error) {
      log.warn('Course lists not moved; trying again at the next launch', error);
    }
  }
}

type Row = { id?: unknown; owner?: unknown };

const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value : []);
const recordOf = (value: unknown): object => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/** `here`, then the rows of `old` it does not have (same course, same account). */
function joinRows(here: unknown, old: unknown): Row[] {
  const rows = [...rowsOf(here)];
  const keyOf = (row: Row) => JSON.stringify([row.owner ?? '', String(row.id)]);
  const seen = new Set(rows.map(keyOf));
  for (const row of rowsOf(old)) {
    if (seen.has(keyOf(row))) continue;
    seen.add(keyOf(row));
    rows.push(row);
  }
  return rows;
}
