/**
 * Course playlists: the only writer of the stored list, kept in step with the
 * account's notes (`playlistMerge.ts`). Port of the desktop app's
 * PlaylistService, with its storage and lookups passed in.
 *
 * A change is stored at once and sent to the notes by a sync shortly after. A
 * write that fails is not rolled back: the next sync sees the difference from
 * the base and sends it again. Signed out, playlists stay in this browser until
 * a sync can run.
 *
 * A course only Yanhe 2.0 has stays in its playlist but is not shown: the web
 * has no Yanhe 2.0 playback (`composables/coursePlaylists.ts` leaves it out).
 */
import type { PlaylistNoteStore } from './playlistNoteStore';
import { encodeCourseTitle } from './courseCloud';
import {
  cleanPlaylistName,
  newPlaylistId,
  playlistCloudCourse,
  PLAYLIST_COURSES_MAX,
  PLAYLIST_NAME_MAX,
  POSITION_STEP,
  sameCourseIds,
  type CoursePlaylist,
  type PlaylistCourse,
  type PlaylistRefusal,
  type PlaylistResult,
} from './coursePlaylists';
import { termOf } from './enrolledList';
import { createLogger } from './logger';
import { baseOfNotes, mergePlaylists, planPlaylistWrites, readPlaylistNotes, sortCourses, type PlaylistSyncBase } from './playlistMerge';
import { mergeSubscribed, plainSubscribed, type SubscribedCourse } from './subscribedList';
import { yanhektIdOf } from './subscriptionSyncPlan';

const log = createLogger('Playlists');

/** A sync starts this long after the last change. */
const SETTLE_MS = 1500;
/** Courses from the notes without a title, filled in per sync. */
const MAX_TITLE_LOOKUPS = 12;

const refuse = (reason: PlaylistRefusal): { ok: false; reason: PlaylistRefusal } => ({ ok: false, reason });

/** Where the playlists and what their notes last held are kept, read afresh each time. */
export interface PlaylistStorage {
  /** The playlists of every account. */
  getCoursePlaylists(): CoursePlaylist[];
  setCoursePlaylists(playlists: CoursePlaylist[]): void;
  getPlaylistSyncBase(owner: string): PlaylistSyncBase | null;
  /** `settled`: the notes now hold everything this browser has. */
  setPlaylistSyncBase(owner: string, base: PlaylistSyncBase, settled: boolean): void;
  /** The account's token while it is the one signed in, else null. */
  getAccountToken(owner: string): string | null;
}

export interface PlaylistLookups {
  /** The current term's key, null when not known. */
  currentTerm(token: string): Promise<string | null>;
  /** What Yanhekt has on a course; null when nothing was found. */
  course(course: PlaylistCourse, token: string, currentTerm: string | null): Promise<SubscribedCourse | null>;
}

/** A course's snapshot as a playlist course: plain fields, no subscription state. */
function courseOf(course: SubscribedCourse, position: number): PlaylistCourse {
  const { owner: _owner, yanhe2MissingAt: _y2, ...fields } = plainSubscribed(course);
  return { ...fields, position };
}

const plainCourse = (course: PlaylistCourse): PlaylistCourse => courseOf(course, course.position);

const respaced = (courses: PlaylistCourse[]): PlaylistCourse[] =>
  courses.map((c, i) => ({ ...c, position: (i + 1) * POSITION_STEP }));

export class PlaylistService {
  private readonly running = new Map<string, { promise: Promise<void>; again: boolean }>();
  /** Courses `fillDetails` asked about in this run. */
  private readonly askedFor = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly configService: PlaylistStorage,
    private readonly lookups: PlaylistLookups,
    private readonly notes: PlaylistNoteStore,
  ) {}

  // ---------- local changes ----------

  /** The account's playlists, oldest first. */
  list(owner: string): CoursePlaylist[] {
    return this.stored().filter((p) => p.owner === owner);
  }

  create(owner: string, name: string, courses: SubscribedCourse[] = []): PlaylistResult {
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
  addCourses(owner: string, id: string, courses: SubscribedCourse[]): PlaylistResult {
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
    if (!token) return false;
    const current = await this.notes.read(token);

    // From here to the store write nothing waits, so a change made during the
    // read is part of the merge, and one made later differs from the new base.
    // An account forgotten meanwhile has no token any more.
    if (!this.configService.getAccountToken(owner)) return false;
    const remote = readPlaylistNotes(current.notes);
    const local = this.list(owner);
    const merged = mergePlaylists(owner, local, remote, this.configService.getPlaylistSyncBase(owner));
    this.replaceOwn(owner, merged.playlists);
    const sent = JSON.stringify(this.list(owner));

    const writes = planPlaylistWrites(remote, merged);
    const result = writes.length
      ? await this.notes.apply(token, current, writes)
      : { notes: current.notes, pending: false, failed: false };
    if (!this.configService.getAccountToken(owner)) return false;
    this.configService.setPlaylistSyncBase(
      owner,
      baseOfNotes(result.notes),
      !result.pending && !result.failed && JSON.stringify(this.list(owner)) === sent,
    );

    await this.fillTitles(owner, token);
    return result.pending && !result.failed;
  }

  /**
   * Fills in what a course added by id (the command line) or on another device
   * arrives without: its teachers and college, and the classrooms and headcount
   * only Yanhekt's course list gives. An earlier term's course is on no list,
   * so it is asked for only when it lacks its teachers. For the playlist page;
   * each course is asked for once per run of the app.
   */
  async fillDetails(owner: string, id: string): Promise<void> {
    const token = this.configService.getAccountToken(owner);
    if (!token) return;
    const thin = (): PlaylistCourse[] =>
      (this.list(owner).find((p) => p.id === id)?.courses ?? [])
        .filter((c) => yanhektIdOf(c) && (!c.professors?.length || !c.classrooms?.length) && !this.askedFor.has(`${owner}:${c.id}`));
    if (!thin().length) return;
    const term = await this.lookups.currentTerm(token).catch(() => null);
    const missing = thin().filter((c) => !c.professors?.length || (!!term && termOf(c) === term));
    missing.forEach((c) => this.askedFor.add(`${owner}:${c.id}`));
    await this.fillCourses(owner, token, missing.map((course) => ({ playlistId: id, course })), term);
  }

  /** A title too long for its note comes from the course's own detail. */
  private async fillTitles(owner: string, token: string): Promise<void> {
    const missing = this.list(owner)
      .flatMap((p) => p.courses.filter((c) => !c.title && yanhektIdOf(c)).map((course) => ({ playlistId: p.id, course })))
      .slice(0, MAX_TITLE_LOOKUPS);
    if (missing.length) await this.fillCourses(owner, token, missing, await this.lookups.currentTerm(token).catch(() => null));
  }

  /** One lookup at a time. Only fills gaps, so it sends nothing to the notes. */
  private async fillCourses(
    owner: string,
    token: string,
    missing: Array<{ playlistId: string; course: PlaylistCourse }>,
    currentTerm: string | null,
  ): Promise<void> {
    for (const { playlistId, course } of missing) {
      const found = await this.lookups.course(course, token, currentTerm).catch(() => null);
      if (!found) {
        this.askedFor.delete(`${owner}:${course.id}`);
        continue;
      }
      // Read again: the playlist may have changed during the lookup.
      const all = this.stored();
      const target = all
        .find((p) => p.owner === owner && p.id === playlistId)
        ?.courses.find((c) => c.id === course.id);
      if (!target) continue;
      const before = JSON.stringify(target);
      // What is stored wins; the answer only fills gaps.
      Object.assign(target, mergeSubscribed({ ...found, id: target.id }, target));
      if (JSON.stringify(target) !== before) this.write(all);
    }
  }

  private schedule(owner: string): void {
    this.cancelTimer(owner);
    const timer = setTimeout(() => {
      this.timers.delete(owner);
      void this.sync(owner);
    }, SETTLE_MS);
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
  private append(current: PlaylistCourse[], courses: SubscribedCourse[]): PlaylistCourse[] | { ok: false; reason: PlaylistRefusal } {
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
