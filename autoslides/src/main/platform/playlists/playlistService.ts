/**
 * Course playlists: the only writer of the stored list, kept in step with the
 * account's notes (`playlistMerge.ts`).
 *
 * A change is stored at once and sent to the notes by a sync shortly after. A
 * write that fails is not rolled back: the next sync sees the difference from
 * the base and sends it again. Signed out, or with Course Sync off, playlists
 * stay on this computer until a sync can run.
 */
import {
  cleanPlaylistName,
  newPlaylistId,
  playlistCloudCourse,
  PLAYLIST_COURSES_MAX,
  PLAYLIST_NAME_MAX,
  POSITION_STEP,
  sameCourseIds,
} from '@common/coursePlaylists';
import { encodeCourseTitle } from '@common/courseCloud';
import { yanhektIdOf } from '@common/pins';
import { courseTermKey } from '@common/searchSources';
import type { CoursePlaylist, PinnedCourse, PlaylistCourse } from '@common/types';
import { createLogger } from '@main/infra/logger';
import type { ApiClient } from '../apiClient';
import type { ConfigService } from '../configService';
import { plainPin } from '../pins/pinSnapshots';
import type { Yanhe2Service } from '../yanhe2/yanhe2Service';
import { baseOfNotes, mergePlaylists, planPlaylistWrites, readPlaylistNotes, sortCourses } from './playlistMerge';
import type { PlaylistNoteStore } from './playlistNoteStore';

const log = createLogger('Playlists');

/** A sync starts this long after the last change. */
const SETTLE_MS = 1500;
/** Courses from the notes without a title, filled in per sync. */
const MAX_TITLE_LOOKUPS = 12;

export type PlaylistRefusal =
  | 'no_account'
  | 'not_found'
  | 'name_empty'
  | 'name_too_long'
  | 'invalid_course'
  | 'too_many_courses';

export type PlaylistResult = { ok: true; playlist: CoursePlaylist } | { ok: false; reason: PlaylistRefusal };

const refuse = (reason: PlaylistRefusal): { ok: false; reason: PlaylistRefusal } => ({ ok: false, reason });

/** A pin's snapshot as a playlist course: plain fields, no pin sync state. */
function courseOf(course: PinnedCourse, position: number): PlaylistCourse {
  const { owner: _owner, yanhe2MissingAt: _y2, yanhektMissingAt: _yk, ...fields } = plainPin(course);
  return { ...fields, position };
}

const plainCourse = (course: PlaylistCourse): PlaylistCourse => courseOf(course, course.position);

const respaced = (courses: PlaylistCourse[]): PlaylistCourse[] =>
  courses.map((c, i) => ({ ...c, position: (i + 1) * POSITION_STEP }));

export class PlaylistService {
  private readonly running = new Map<string, { promise: Promise<void>; again: boolean }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly configService: ConfigService,
    private readonly apiClient: ApiClient,
    private readonly yanhe2Service: Yanhe2Service,
    private readonly notes: PlaylistNoteStore,
    /** Called after the stored list changed, to broadcast config. */
    private readonly onChange: () => void,
  ) {}

  // ---------- local changes ----------

  /** The account's playlists, oldest first. */
  list(owner: string): CoursePlaylist[] {
    return this.stored().filter((p) => p.owner === owner);
  }

  create(owner: string, name: string, courses: PinnedCourse[] = []): PlaylistResult {
    if (!owner) return refuse('no_account');
    const checked = this.checkName(name);
    if (typeof checked !== 'string') return checked;
    const taken = new Set(this.stored().map((p) => p.id));
    let id = newPlaylistId();
    while (taken.has(id)) id = newPlaylistId();
    const added = this.append([], courses);
    if (!Array.isArray(added)) return added;
    return this.put({ id, name: checked, owner, courses: added });
  }

  rename(owner: string, id: string, name: string): PlaylistResult {
    const checked = this.checkName(name);
    if (typeof checked !== 'string') return checked;
    return this.change(owner, id, (playlist) => ({ ...playlist, name: checked }));
  }

  /** Add at the end. A course already in the playlist keeps its place. */
  addCourses(owner: string, id: string, courses: PinnedCourse[]): PlaylistResult {
    return this.change(owner, id, (playlist) => {
      const added = this.append(playlist.courses, courses);
      return Array.isArray(added) ? { ...playlist, courses: added } : added;
    });
  }

  /** Remove by course key (`PlaylistCourse.id`). Keys not in the playlist are ignored. */
  removeCourses(owner: string, id: string, keys: string[]): PlaylistResult {
    return this.change(owner, id, (playlist) => ({
      ...playlist,
      courses: playlist.courses.filter((c) => !keys.includes(c.id)),
    }));
  }

  /** Move a course to `index` (0 = first) in the playlist without it. */
  moveCourse(owner: string, id: string, key: string, index: number): PlaylistResult {
    return this.change(owner, id, (playlist) => {
      const from = playlist.courses.findIndex((c) => c.id === key);
      if (from < 0) return refuse('not_found');
      const rest = playlist.courses.filter((_, i) => i !== from);
      const to = Math.max(0, Math.min(rest.length, Math.trunc(index) || 0));
      if (to === from) return playlist;
      const before = rest[to - 1]?.position ?? 0;
      const after = rest[to]?.position ?? before + 2 * POSITION_STEP;
      const position = Math.floor((before + after) / 2);
      const moved = [...rest.slice(0, to), { ...playlist.courses[from], position }, ...rest.slice(to)];
      // No room between its neighbours: space the whole playlist out again.
      return { ...playlist, courses: position > before && position < after ? moved : respaced(moved) };
    });
  }

  remove(owner: string, id: string): boolean {
    const all = this.stored();
    const next = all.filter((p) => !(p.owner === owner && p.id === id));
    if (next.length === all.length) return false;
    this.write(next);
    this.schedule(owner);
    return true;
  }

  // ---------- sync ----------

  /**
   * Bring the account's playlists and its notes into step. One at a time per
   * account; asked again while running, it runs once more afterwards.
   */
  sync(owner: string): Promise<void> {
    if (!owner) return Promise.resolve();
    this.cancelTimer(owner);
    const current = this.running.get(owner);
    if (current) {
      current.again = true;
      return current.promise;
    }
    const state = { promise: Promise.resolve(), again: true };
    this.running.set(owner, state);
    state.promise = (async () => {
      let more = false;
      try {
        while (state.again) {
          state.again = false;
          more = await this.syncOnce(owner);
        }
      } catch (error) {
        more = false;
        log.warn('Playlist sync failed:', error instanceof Error ? error.message : error);
      } finally {
        this.running.delete(owner);
      }
      if (more) this.schedule(owner);
    })();
    return state.promise;
  }

  /** Returns whether writes were left for another run. */
  private async syncOnce(owner: string): Promise<boolean> {
    const token = this.configService.getAccountToken(owner);
    if (!token || !this.notes.enabled()) return false;
    const current = await this.notes.read(token);

    // From here to the store write nothing waits, so a change made during the
    // read is part of the merge, and one made later differs from the new base.
    // An account forgotten meanwhile has no token any more.
    if (!this.configService.getAccountToken(owner)) return false;
    const remote = readPlaylistNotes(current.notes);
    const local = this.list(owner);
    const merged = mergePlaylists(owner, local, remote, this.configService.getPlaylistSyncBase(owner));
    this.replaceOwn(owner, merged.playlists);

    const writes = planPlaylistWrites(remote, merged);
    const result = writes.length
      ? await this.notes.apply(token, current, writes)
      : { notes: current.notes, pending: false, failed: false };
    if (!this.configService.getAccountToken(owner)) return false;
    this.configService.setPlaylistSyncBase(owner, baseOfNotes(result.notes));

    await this.fillTitles(owner, token);
    return result.pending && !result.failed;
  }

  /** A title too long for its note comes from the course's own detail. */
  private async fillTitles(owner: string, token: string): Promise<void> {
    const missing = this.list(owner)
      .flatMap((p) => p.courses.filter((c) => !c.title).map((course) => ({ playlistId: p.id, course })))
      .slice(0, MAX_TITLE_LOOKUPS);
    for (const { playlistId, course } of missing) {
      const found = await this.lookUp(owner, token, course).catch(() => null);
      if (!found?.title) continue;
      // Read again: the playlist may have changed during the lookup.
      const all = this.stored();
      const target = all
        .find((p) => p.owner === owner && p.id === playlistId)
        ?.courses.find((c) => c.id === course.id);
      if (!target || target.title) continue;
      target.title = found.title;
      if (!target.professors?.length && found.professors.length) {
        target.professors = found.professors;
        target.instructor = found.professors.join(', ');
      }
      this.write(all);
    }
  }

  private async lookUp(owner: string, token: string, course: PlaylistCourse): Promise<{ title: string; professors: string[] } | null> {
    const id = yanhektIdOf(course);
    if (id) {
      const detail = await this.apiClient.getCourseDetailOrIndex(id, token, courseTermKey(course));
      return { title: detail.title, professors: detail.professors ?? [] };
    }
    if (!course.yanhe2Id || !this.yanhe2Service.isSignedIn(owner)) return null;
    const detail = await this.yanhe2Service.getCourseDetail(owner, { courseId: course.yanhe2Id });
    if (detail.kind !== 'ok') return null;
    return { title: detail.data.title, professors: detail.data.teacher ? [detail.data.teacher] : [] };
  }

  private schedule(owner: string): void {
    this.cancelTimer(owner);
    const timer = setTimeout(() => {
      this.timers.delete(owner);
      void this.sync(owner);
    }, SETTLE_MS);
    timer.unref?.();
    this.timers.set(owner, timer);
  }

  private cancelTimer(owner: string): void {
    const timer = this.timers.get(owner);
    if (timer) clearTimeout(timer);
    this.timers.delete(owner);
  }

  // ---------- storage ----------

  private checkName(name: string): string | { ok: false; reason: PlaylistRefusal } {
    const clean = cleanPlaylistName(name);
    if (!clean) return refuse('name_empty');
    return clean.length > PLAYLIST_NAME_MAX ? refuse('name_too_long') : clean;
  }

  /** `current` with `courses` after it, each course once; a refusal changes nothing. */
  private append(current: PlaylistCourse[], courses: PinnedCourse[]): PlaylistCourse[] | { ok: false; reason: PlaylistRefusal } {
    const out = [...current];
    for (const course of courses) {
      const next = courseOf(course, (out[out.length - 1]?.position ?? 0) + POSITION_STEP);
      const ids = playlistCloudCourse(next);
      if (!encodeCourseTitle(ids)) return refuse('invalid_course');
      if (!out.some((c) => sameCourseIds(playlistCloudCourse(c), ids))) out.push(next);
    }
    return out.length > PLAYLIST_COURSES_MAX ? refuse('too_many_courses') : out;
  }

  private change(
    owner: string,
    id: string,
    edit: (playlist: CoursePlaylist) => CoursePlaylist | { ok: false; reason: PlaylistRefusal },
  ): PlaylistResult {
    const playlist = this.list(owner).find((p) => p.id === id);
    if (!playlist) return refuse('not_found');
    const next = edit(playlist);
    if ('ok' in next) return next;
    return JSON.stringify(next) === JSON.stringify(playlist) ? { ok: true, playlist } : this.put(next);
  }

  private put(playlist: CoursePlaylist): PlaylistResult {
    const all = this.stored();
    const index = all.findIndex((p) => p.owner === playlist.owner && p.id === playlist.id);
    if (index < 0) all.push(playlist);
    else all[index] = playlist;
    this.write(all);
    this.schedule(playlist.owner);
    return { ok: true, playlist };
  }

  private replaceOwn(owner: string, playlists: CoursePlaylist[]): void {
    const all = this.stored();
    const next = [...playlists, ...all.filter((p) => p.owner !== owner)];
    const key = (list: CoursePlaylist[]) => JSON.stringify(this.plain(list));
    if (key(next) !== key(all)) this.write(next);
  }

  private stored(): CoursePlaylist[] {
    return this.plain(this.configService.getCoursePlaylists());
  }

  private write(playlists: CoursePlaylist[]): void {
    this.configService.setCoursePlaylists(this.plain(playlists));
    this.onChange();
  }

  /** Plain copies with the fields in a fixed order, so equal playlists compare equal. */
  private plain(playlists: CoursePlaylist[]): CoursePlaylist[] {
    return playlists.map((p) => ({
      id: p.id,
      name: p.name,
      owner: p.owner,
      courses: sortCourses(p.courses.map(plainCourse)),
    }));
  }
}
