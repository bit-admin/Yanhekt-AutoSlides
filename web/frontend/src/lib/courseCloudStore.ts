/**
 * Reads and writes the course notes of one account (`./courseCloud`). Port of
 * the desktop app's CourseCloudStore. Every call takes the account's token, so
 * a run cannot cross an account switch. Notes in these groups that AutoSlides
 * did not write are left alone.
 */
import {
  COURSE_CLOUD_GROUPS,
  courseCloudKey,
  decodeCourseTitle,
  type CloudCourse,
  type CourseCloudKind,
} from './courseCloud';
import { decodePlaylistNote, PLAYLIST_GROUP } from './coursePlaylists';
import { planCloudWrites, type CloudNote } from './courseCloudPlan';
import { createLogger } from './logger';

const log = createLogger('CourseCloud');

const PAGE_SIZE = 500;
const MAX_PAGES = 20;
/** Writes one run makes at most; the rest go out with the next sync. */
const MAX_WRITES = 30;

/** A walk of the note list is shared by the reads that start within this long. */
const WALK_REUSE_MS = 60 * 1000;

export interface CloudSnapshot {
  /** The group's id, null when the account does not have it yet. */
  groupId: number | null;
  notes: CloudNote[];
}

/** A note as Yanhekt has it. */
export interface RawNote {
  id: number;
  title: string;
}

/** The playlists' group (`ASplay`). */
export interface PlaylistNotes {
  /** The group's id, null when the account does not have it yet. */
  groupId: number | null;
  notes: RawNote[];
}

export type CloudSnapshots = Record<CourseCloudKind, CloudSnapshot> & { playlists: PlaylistNotes };

type GroupKind = keyof CloudSnapshots;

export type CourseCloudSend = <T>(
  method: string,
  path: string,
  token: string,
  body?: Record<string, unknown>,
) => Promise<T>;

interface NoteRow {
  id: number;
  title: string;
  note_group_id: number;
  deleted?: number;
}

export class CourseCloudStore {
  private readonly walks = new Map<string, { at: number; value: Promise<CloudSnapshots> }>();

  constructor(private readonly send: CourseCloudSend) {}

  /** The group's courses. Throws when the list could not be read whole. */
  async read(token: string, kind: CourseCloudKind): Promise<CloudSnapshot> {
    return (await this.readAll(token))[kind];
  }

  /**
   * Every group, from one walk of the note list. Calls within a minute share
   * the walk (the enrolled list and the subscription sync start together),
   * and any write through this store starts the next one fresh.
   */
  readAll(token: string): Promise<CloudSnapshots> {
    const now = Date.now();
    for (const [key, walk] of this.walks) if (now - walk.at >= WALK_REUSE_MS) this.walks.delete(key);
    const hit = this.walks.get(token);
    if (hit) return hit.value;
    const value = this.walk(token);
    this.walks.set(token, { at: now, value });
    value.catch(() => {
      if (this.walks.get(token)?.value === value) this.walks.delete(token);
    });
    return value;
  }

  /** The next read walks again: the notes were written outside this store. */
  forget(token: string): void {
    this.walks.delete(token);
  }

  private async walk(token: string): Promise<CloudSnapshots> {
    const groups = await this.groupsByKind(token);
    const kindOf = new Map<number, GroupKind>();
    for (const kind of Object.keys(groups) as GroupKind[]) for (const id of groups[kind]) kindOf.set(id, kind);
    const notes: Record<CourseCloudKind, CloudNote[]> = { enrolled: [], subscribed: [] };
    const playlists: RawNote[] = [];
    for (let page = 1; kindOf.size; page++) {
      const qs = new URLSearchParams({
        with_brief: 'false',
        keyword: '',
        page: String(page),
        page_size: String(PAGE_SIZE),
        with_page: 'true',
      });
      const result = await this.send<{ data: NoteRow[]; last_page: number }>('GET', `/v1/note/list?${qs}`, token);
      for (const row of result.data ?? []) {
        const kind = kindOf.get(row.note_group_id);
        if (row.deleted || !kind) continue;
        if (kind === 'playlists') {
          if (decodePlaylistNote(row.title)) playlists.push({ id: row.id, title: row.title });
          continue;
        }
        const course = decodeCourseTitle(row.title);
        if (course) notes[kind].push({ id: row.id, rawTitle: row.title, course });
      }
      const last = Number(result.last_page) || 1;
      // A partial list would read as courses removed on another computer.
      if (last > MAX_PAGES) throw new Error('Note list is too long to read whole');
      if (page >= last) break;
    }
    return {
      enrolled: { groupId: groups.enrolled[0] ?? null, notes: notes.enrolled },
      subscribed: { groupId: groups.subscribed[0] ?? null, notes: notes.subscribed },
      playlists: { groupId: groups.playlists[0] ?? null, notes: playlists },
    };
  }

  /**
   * Make the group hold `wanted`, within the write budget. Returns the keys
   * the group holds afterwards. A failed write stays for the next sync.
   */
  async reconcile(
    token: string,
    kind: CourseCloudKind,
    wanted: CloudCourse[],
    snapshot: CloudSnapshot,
  ): Promise<string[]> {
    this.walks.delete(token);
    const plan = planCloudWrites(snapshot.notes, wanted);
    const held = new Set(plan.unchanged);
    const noteOf = (id: number) => snapshot.notes.find((n) => n.id === id);
    let budget = MAX_WRITES;

    let groupId = snapshot.groupId;
    if (groupId === null && plan.create.length) {
      await this.send('POST', '/v1/note/group', token, { name: COURSE_CLOUD_GROUPS[kind] });
      [groupId] = (await this.groupsByKind(token))[kind];
      if (!groupId) throw new Error('Created note group was not listed');
    }

    for (const item of plan.retitle) {
      if (budget-- <= 0) {
        if (noteOf(item.id)) held.add(item.key);
        continue;
      }
      try {
        await this.send('PUT', '/v1/note', token, { id: item.id, title: item.title });
      } catch (error) {
        log.warn('Course note update failed:', message(error));
      }
      held.add(item.key);
    }

    for (const item of plan.create) {
      if (budget-- <= 0) break;
      if (await this.createNote(token, groupId as number, item.title)) held.add(item.key);
    }

    // A note still there stays in the result: left out, the next sync would
    // read it as a course added elsewhere and bring back what was just removed.
    for (const id of plan.remove) {
      let gone = false;
      if (budget-- > 0) {
        try {
          await this.send('DELETE', '/v1/note', token, { id });
          gone = true;
        } catch (error) {
          log.warn('Course note delete failed:', message(error));
        }
      }
      const note = noteOf(id);
      if (!gone && note) held.add(courseCloudKey(note.course));
    }
    // A read that started while these writes ran saw them half done.
    this.walks.delete(token);
    return [...held];
  }

  private async createNote(token: string, groupId: number, title: string): Promise<boolean> {
    let id: number | null = null;
    try {
      ({ id } = await this.send<{ id: number }>('POST', '/v1/note', token, { content: '', version: 2 }));
      await this.send('PUT', '/v1/note', token, { id, title, note_group_id: groupId });
      return true;
    } catch (error) {
      log.warn('Course note create failed:', message(error));
      // Do not leave a blank note in the student's list.
      if (id !== null) await this.send('DELETE', '/v1/note', token, { id }).catch(() => undefined);
      return false;
    }
  }

  /** Ids of each kind's groups, oldest first (two computers may each create one). */
  private async groupsByKind(token: string): Promise<Record<GroupKind, number[]>> {
    const groups = await this.send<Array<{ id: number; name: string }>>(
      'GET',
      '/v1/note/group/list?with_note=false',
      token,
    );
    const list = Array.isArray(groups) ? groups : [];
    const idsOf = (name: string) =>
      list.filter((g) => g.name === name).map((g) => g.id).sort((a, b) => a - b);
    return {
      enrolled: idsOf(COURSE_CLOUD_GROUPS.enrolled),
      subscribed: idsOf(COURSE_CLOUD_GROUPS.subscribed),
      playlists: idsOf(PLAYLIST_GROUP),
    };
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
