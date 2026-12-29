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
export const COURSE_LIST_KEYS = ['coursePlaylists'] as const;

/** Each list's sync record. */
const RECORD_OF: Record<string, string> = {
  coursePlaylists: 'playlistSyncBase',
};

/** The defaults of the config file: without the lists kept here. */
export function configFileDefaults(): Partial<typeof defaultConfig> {
  const defaults: Partial<typeof defaultConfig> = { ...defaultConfig };
  for (const key of COURSE_LIST_KEYS) delete defaults[key];
  return defaults;
}

export class CourseListStore {
  // Like ConfigService: electron-store's type definitions are incorrect.
  private readonly store: any;

  constructor() {
    // No defaults, so opening it writes nothing. A damaged file starts empty
    // instead of stopping the app; the lists come back with the next sync.
    this.store = new ElectronStore({ name: COURSE_LIST_FILE, clearInvalidConfig: true });
    this.repair();
  }

  get(key: string): unknown {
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
}
