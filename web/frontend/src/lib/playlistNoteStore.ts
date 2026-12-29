/**
 * Reads and writes the notes of the account's playlists (`ASplay`,
 * `./coursePlaylists`). Port of the desktop app's PlaylistNoteStore. Every call takes the account's token, so a run
 * cannot cross an account switch. Notes in the group that AutoSlides did not
 * write are left alone.
 */
import type { CourseCloudSend, CourseCloudStore, PlaylistNotes, RawNote } from './courseCloudStore';
import { PLAYLIST_GROUP } from './coursePlaylists';
import { createLogger } from './logger';
import type { NoteWrite } from './playlistMerge';

const log = createLogger('PlaylistNotes');

/** Writes one run makes at most; the caller runs again for the rest. */
export const MAX_WRITES = 30;
/** A run stops after this many failures: Yanhekt is not taking writes now. */
const MAX_FAILURES = 3;

export interface PlaylistWriteResult {
  /** What the group holds afterwards. */
  notes: RawNote[];
  /** Writes left for the next run. */
  pending: boolean;
  failed: boolean;
}

export class PlaylistNoteStore {
  constructor(
    private readonly send: CourseCloudSend,
    private readonly cloud: Pick<CourseCloudStore, 'readAll' | 'forget'>,
  ) {}

  /**
   * The playlist notes, from the walk the course lists share
   * (`CourseCloudStore.readAll`). Throws when the list could not be read whole.
   */
  async read(token: string): Promise<PlaylistNotes> {
    return (await this.cloud.readAll(token)).playlists;
  }

  /** Make the writes in order, within the run's budget. Throws only when the group cannot be made. */
  async apply(token: string, current: PlaylistNotes, writes: NoteWrite[]): Promise<PlaylistWriteResult> {
    this.cloud.forget(token);
    try {
      return await this.write(token, current, writes);
    } finally {
      // A read that started while these writes ran saw them half done.
      this.cloud.forget(token);
    }
  }

  private async write(token: string, current: PlaylistNotes, writes: NoteWrite[]): Promise<PlaylistWriteResult> {
    const held = new Map(current.notes.map((n) => [n.id, n.title]));
    const now = writes.slice(0, MAX_WRITES);
    let { groupId } = current;
    if (groupId === null && now.some((w) => w.op === 'create')) {
      await this.send('POST', '/v1/note/group', token, { name: PLAYLIST_GROUP });
      [groupId = null] = await this.groupIds(token);
      if (groupId === null) throw new Error('Created note group was not listed');
    }

    let failures = 0;
    for (const write of now) {
      if (failures >= MAX_FAILURES) break;
      try {
        if (write.op === 'create') held.set(await this.create(token, groupId as number, write.title), write.title);
        else if (write.op === 'retitle') {
          await this.send('PUT', '/v1/note', token, { id: write.id, title: write.title });
          held.set(write.id, write.title);
        } else {
          await this.send('DELETE', '/v1/note', token, { id: write.id });
          held.delete(write.id);
        }
      } catch (error) {
        failures++;
        log.warn(`Playlist note ${write.op} failed:`, error instanceof Error ? error.message : error);
      }
    }
    return {
      notes: [...held].map(([id, title]) => ({ id, title })),
      pending: writes.length > now.length,
      failed: failures > 0,
    };
  }

  private async create(token: string, groupId: number, title: string): Promise<number> {
    const { id } = await this.send<{ id: number }>('POST', '/v1/note', token, { content: '', version: 2 });
    try {
      await this.send('PUT', '/v1/note', token, { id, title, note_group_id: groupId });
    } catch (error) {
      // Do not leave a blank note in the student's list.
      await this.send('DELETE', '/v1/note', token, { id }).catch(() => undefined);
      throw error;
    }
    return id;
  }

  /** The group's ids, oldest first (two computers may each create one). */
  private async groupIds(token: string): Promise<number[]> {
    const groups = await this.send<Array<{ id: number; name: string }>>('GET', '/v1/note/group/list?with_note=false', token);
    return (Array.isArray(groups) ? groups : [])
      .filter((g) => g.name === PLAYLIST_GROUP)
      .map((g) => g.id)
      .sort((a, b) => a - b);
  }
}
