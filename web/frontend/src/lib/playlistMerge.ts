/**
 * One account's playlists: what this computer has, what the notes have, and
 * what the notes had after the last sync (the base), merged into one. Pure.
 * Port of the desktop app's main/platform/playlists/playlistMerge.ts.
 *
 * - A playlist is deleted only by its `D` note, or by being gone here while
 *   the base has it. Notes that are simply missing (the student cleared the
 *   group) delete nothing: the playlist stays and its notes are written again.
 * - Inside a playlist whose own note is there, a course the base had and one
 *   side lacks was removed on that side. A course the base did not have was
 *   added.
 * - A name or position changed here since the base wins; otherwise the notes'.
 */
import {
  decodePlaylistNote,
  encodeDeletedTitle,
  encodeListTitle,
  encodePlaylistCourseTitle,
  playlistCloudCourse,
  sameCourseIds,
  type CoursePlaylist,
  type PlaylistCourse,
} from './coursePlaylists';
import { courseCloudKey, type CloudCourse } from './courseCloud';
import type { RawNote } from './courseCloudStore';

/** What one account's playlist notes (`ASplay`) held after its last sync. */
export interface PlaylistSyncBase {
  lists: Array<{
    id: string;
    name: string;
    courses: Array<{ yanhektId: string; yanhe2Id: string; position: number }>;
  }>;
}

interface RemoteCourse {
  noteId: number;
  position: number;
  course: CloudCourse;
}

interface RemoteList {
  /** The playlist's own note; null when only course notes were found. */
  header: { noteId: number; name: string } | null;
  courses: RemoteCourse[];
}

export interface RemotePlaylists {
  lists: Map<string, RemoteList>;
  deleted: Map<string, number>;
  /** Second notes for something another note already says. */
  duplicates: number[];
}

/** The notes read as playlists. Of two notes for one thing the older counts. */
export function readPlaylistNotes(notes: RawNote[]): RemotePlaylists {
  const out: RemotePlaylists = { lists: new Map(), deleted: new Map(), duplicates: [] };
  const listOf = (id: string): RemoteList => {
    let list = out.lists.get(id);
    if (!list) out.lists.set(id, (list = { header: null, courses: [] }));
    return list;
  };
  for (const { id: noteId, title } of [...notes].sort((a, b) => a.id - b.id)) {
    const note = decodePlaylistNote(title);
    if (!note) continue;
    if (note.kind === 'deleted') {
      if (out.deleted.has(note.playlistId)) out.duplicates.push(noteId);
      else out.deleted.set(note.playlistId, noteId);
      continue;
    }
    const list = listOf(note.playlistId);
    if (note.kind === 'list') {
      if (list.header) out.duplicates.push(noteId);
      else list.header = { noteId, name: note.name };
    } else if (list.courses.some((c) => sameCourseIds(c.course, note.course))) {
      out.duplicates.push(noteId);
    } else {
      list.courses.push({ noteId, position: note.position, course: note.course });
    }
  }
  return out;
}

/** The notes as the next sync's base. A playlist without its own note is not in it. */
export function baseOfNotes(notes: RawNote[]): PlaylistSyncBase {
  const remote = readPlaylistNotes(notes);
  const lists: PlaylistSyncBase['lists'] = [];
  for (const [id, list] of remote.lists) {
    if (!list.header || remote.deleted.has(id)) continue;
    lists.push({
      id,
      name: list.header.name,
      courses: list.courses.map(({ position, course }) => ({
        yanhektId: course.yanhektId,
        yanhe2Id: course.yanhe2Id,
        position,
      })),
    });
  }
  return { lists };
}

export const sortCourses = (courses: PlaylistCourse[]): PlaylistCourse[] =>
  [...courses].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const courseFromNote = ({ position, course }: RemoteCourse): PlaylistCourse => ({
  id: courseCloudKey(course),
  yanhe2Id: course.yanhe2Id || undefined,
  title: course.title,
  number: course.number || undefined,
  school_year: course.school_year || undefined,
  semester: course.semester || undefined,
  position,
});

/** This computer's course with what only the note knows. */
function fillFromNote(local: PlaylistCourse, course: CloudCourse): PlaylistCourse {
  return {
    ...local,
    id: playlistCloudCourse(local).yanhektId || course.yanhektId || local.id,
    yanhe2Id: local.yanhe2Id || course.yanhe2Id || undefined,
    title: local.title || course.title,
    number: local.number || course.number || undefined,
    school_year: local.school_year || course.school_year || undefined,
    semester: local.semester || course.semester || undefined,
  };
}

type BaseList = PlaylistSyncBase['lists'][number];

function mergeCourses(local: PlaylistCourse[], remote: RemoteList, base: BaseList | undefined): PlaylistCourse[] {
  const out: PlaylistCourse[] = [];
  const taken = new Set<RemoteCourse>();
  // A note that has both sites' ids can join two courses known by one id each.
  const add = (course: PlaylistCourse): void => {
    const ids = playlistCloudCourse(course);
    if (!out.some((c) => sameCourseIds(playlistCloudCourse(c), ids))) out.push(course);
  };
  for (const course of local) {
    const ids = playlistCloudCourse(course);
    const note = remote.courses.find((c) => !taken.has(c) && sameCourseIds(c.course, ids));
    const was = base?.courses.find((c) => sameCourseIds(c, ids));
    if (note) {
      taken.add(note);
      const movedHere = !!was && was.position !== course.position;
      add({ ...fillFromNote(course, note.course), position: movedHere ? course.position : note.position });
    } else if (!was || !remote.header) {
      add(course);
    }
  }
  for (const note of remote.courses) {
    if (taken.has(note) || base?.courses.some((c) => sameCourseIds(c, note.course))) continue;
    add(courseFromNote(note));
  }
  return sortCourses(out);
}

export interface PlaylistMerge {
  playlists: CoursePlaylist[];
  /** Playlists the notes must say are deleted. */
  deleted: string[];
}

export function mergePlaylists(
  owner: string,
  local: CoursePlaylist[],
  remote: RemotePlaylists,
  base: PlaylistSyncBase | null,
): PlaylistMerge {
  const deleted = new Set(remote.deleted.keys());
  const playlists: CoursePlaylist[] = [];
  const localIds = new Set(local.map((p) => p.id));

  for (const was of base?.lists ?? []) if (!localIds.has(was.id)) deleted.add(was.id);

  for (const playlist of local) {
    if (deleted.has(playlist.id)) continue;
    const there = remote.lists.get(playlist.id);
    if (!there) {
      playlists.push(playlist);
      continue;
    }
    const was = base?.lists.find((l) => l.id === playlist.id);
    const renamedHere = !!was && was.name !== playlist.name;
    playlists.push({
      ...playlist,
      name: there.header && !renamedHere ? there.header.name : playlist.name,
      courses: mergeCourses(playlist.courses, there, was),
    });
  }
  for (const [id, list] of remote.lists) {
    // Without its own note it is half gone or half written: leave it for now.
    if (!list.header || localIds.has(id) || deleted.has(id)) continue;
    playlists.push({ id, name: list.header.name, owner, courses: mergeCourses([], list, undefined) });
  }
  playlists.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { playlists, deleted: [...deleted] };
}

export type NoteWrite =
  | { op: 'create'; title: string }
  | { op: 'retitle'; id: number; title: string }
  | { op: 'remove'; id: number };

/**
 * What to change so the notes hold the merged playlists, in the order that is
 * safe to stop at: deletions are marked before their courses go, and a
 * playlist's own note comes before its courses. Notes of a playlist that is in
 * neither list are left alone.
 */
export function planPlaylistWrites(remote: RemotePlaylists, wanted: PlaylistMerge): NoteWrite[] {
  const marks: NoteWrite[] = [];
  const headers: NoteWrite[] = [];
  const courses: NoteWrite[] = [];
  const removals: NoteWrite[] = remote.duplicates.map((id) => ({ op: 'remove', id }));

  for (const playlistId of wanted.deleted) {
    const list = remote.lists.get(playlistId);
    const title = encodeDeletedTitle(playlistId);
    if (!remote.deleted.has(playlistId)) {
      marks.push(list?.header ? { op: 'retitle', id: list.header.noteId, title } : { op: 'create', title });
    } else if (list?.header) {
      removals.push({ op: 'remove', id: list.header.noteId });
    }
    for (const course of list?.courses ?? []) removals.push({ op: 'remove', id: course.noteId });
  }

  for (const playlist of wanted.playlists) {
    const list = remote.lists.get(playlist.id);
    if (!list?.header) headers.push({ op: 'create', title: encodeListTitle(playlist.id, playlist.name) });
    else if (list.header.name !== playlist.name) {
      headers.push({ op: 'retitle', id: list.header.noteId, title: encodeListTitle(playlist.id, playlist.name) });
    }

    const kept = new Set<RemoteCourse>();
    for (const course of playlist.courses) {
      const mine = playlistCloudCourse(course);
      const note = list?.courses.find((c) => !kept.has(c) && sameCourseIds(c.course, mine));
      if (!note) {
        const title = encodePlaylistCourseTitle(playlist.id, course.position, mine);
        if (title) courses.push({ op: 'create', title });
        continue;
      }
      kept.add(note);
      // What the note already says stays, so two computers that know a course
      // by slightly different details do not rewrite it in turns.
      const said = note.course;
      const title = encodePlaylistCourseTitle(playlist.id, course.position, {
        yanhektId: said.yanhektId || mine.yanhektId,
        yanhe2Id: said.yanhe2Id || mine.yanhe2Id,
        school_year: said.school_year || mine.school_year,
        semester: said.semester || mine.semester,
        number: said.number || mine.number,
        title: said.title || mine.title,
      });
      const now = encodePlaylistCourseTitle(playlist.id, note.position, said);
      if (title && title !== now) courses.push({ op: 'retitle', id: note.noteId, title });
    }
    for (const note of list?.courses ?? []) if (!kept.has(note)) removals.push({ op: 'remove', id: note.noteId });
  }
  return [...marks, ...headers, ...courses, ...removals];
}
