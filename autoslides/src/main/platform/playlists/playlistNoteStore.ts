/**
 * Reads and writes the notes of the account's playlists (`ASplay`,
 * `@common/coursePlaylists`). Every call takes the account's token, so a run
 * cannot cross an account switch. Notes in the group that AutoSlides did not
 * write are left alone.
 */
import { decodePlaylistNote, PLAYLIST_GROUP } from '@common/coursePlaylists';
import { createLogger } from '@main/infra/logger';
import type { IntranetApiTransport } from '../intranetApiTransport';
import { CbizClient } from '../yanhekt/cbizClient';
import { CbizEndpoints } from '../yanhekt/cbizEndpoints';
import type { NoteWrite, RawNote } from './playlistMerge';

const log = createLogger('PlaylistNotes');

const PAGE_SIZE = 500;
const MAX_PAGES = 20;
/** Writes one run makes at most; the caller runs again for the rest. */
export const MAX_WRITES = 30;
/** A run stops after this many failures: Yanhekt is not taking writes now. */
const MAX_FAILURES = 3;

export interface PlaylistNotes {
  /** The group's id, null when the account does not have it yet. */
  groupId: number | null;
  notes: RawNote[];
}

export interface PlaylistWriteResult {
  /** What the group holds afterwards. */
  notes: RawNote[];
  /** Writes left for the next run. */
  pending: boolean;
  failed: boolean;
}

export class PlaylistNoteStore {
  private readonly api: CbizEndpoints;

  constructor(
    private readonly configService: { getCourseCloudSync(): boolean },
    transport: Pick<IntranetApiTransport, 'send'>,
  ) {
    this.api = new CbizEndpoints(new CbizClient(transport));
  }

  /** Settings → General → Course Sync. */
  enabled(): boolean {
    return this.configService.getCourseCloudSync();
  }

  /** The playlist notes. Throws when the list could not be read whole. */
  async read(token: string): Promise<PlaylistNotes> {
    const groupIds = await this.groupIds(token);
    const notes: RawNote[] = [];
    for (let page = 1; groupIds.length; page++) {
      const result = await this.api.noteList(token, page, PAGE_SIZE);
      for (const row of result.data ?? []) {
        if (row.deleted || !groupIds.includes(row.note_group_id)) continue;
        if (decodePlaylistNote(row.title)) notes.push({ id: row.id, title: row.title });
      }
      const last = Number(result.last_page) || 1;
      // A partial list would read as courses removed on another computer.
      if (last > MAX_PAGES) throw new Error('Note list is too long to read whole');
      if (page >= last) break;
    }
    return { groupId: groupIds[0] ?? null, notes };
  }

  /** Make the writes in order, within the run's budget. Throws only when the group cannot be made. */
  async apply(token: string, current: PlaylistNotes, writes: NoteWrite[]): Promise<PlaylistWriteResult> {
    const held = new Map(current.notes.map((n) => [n.id, n.title]));
    const now = writes.slice(0, MAX_WRITES);
    let { groupId } = current;
    if (groupId === null && now.some((w) => w.op === 'create')) {
      await this.api.createNoteGroup(token, PLAYLIST_GROUP);
      [groupId = null] = await this.groupIds(token);
      if (groupId === null) throw new Error('Created note group was not listed');
    }

    let failures = 0;
    for (const write of now) {
      if (failures >= MAX_FAILURES) break;
      try {
        if (write.op === 'create') held.set(await this.create(token, groupId as number, write.title), write.title);
        else if (write.op === 'retitle') {
          await this.api.updateNote(token, { id: write.id, title: write.title });
          held.set(write.id, write.title);
        } else {
          await this.api.deleteNote(token, write.id);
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
    const { id } = await this.api.createNote(token);
    try {
      await this.api.updateNote(token, { id, title, note_group_id: groupId });
    } catch (error) {
      // Do not leave a blank note in the student's list.
      await this.api.deleteNote(token, id).catch(() => undefined);
      throw error;
    }
    return id;
  }

  /** The group's ids, oldest first (two computers may each create one). */
  private async groupIds(token: string): Promise<number[]> {
    const groups = await this.api.noteGroups(token);
    return (Array.isArray(groups) ? groups : [])
      .filter((g) => g.name === PLAYLIST_GROUP)
      .map((g) => g.id)
      .sort((a, b) => a - b);
  }
}
