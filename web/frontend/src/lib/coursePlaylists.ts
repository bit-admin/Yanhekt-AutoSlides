/**
 * Course playlists, and how they are kept in the account's Yanhekt notes. Port
 * of the desktop app's shared/coursePlaylists.ts: both write the same titles.
 *
 * Like the course lists in `courseCloud.ts`, everything lives in the titles of
 * empty notes, here in the group `ASplay`. One note names a playlist and one
 * note stands for each course in it, so two computers can change different
 * courses of one playlist without overwriting each other.
 *
 * Titles:
 *   ASP1|L|<playlist>|<name>
 *   ASP1|D|<playlist>                                     (deleted)
 *   ASP1|C|<playlist>|<position>|<yanhekt id>|<yanhe2 id>|<term>|<number>|<title>
 *
 * A deleted playlist leaves its `D` note behind: that note, never a missing
 * one, is what tells other computers to delete their copy.
 */
import { cloudCourseOf, COURSE_CLOUD_TITLE_MAX, decodeCourseTitle, encodeCourseTitle, type CloudCourse } from './courseCloud';
import type { SubscribedCourse } from './subscribedList';

/** One course of a playlist, with the fields its card shows. */
export interface PlaylistCourse extends Omit<SubscribedCourse, 'owner' | 'yanhe2MissingAt'> {
  /** Ascending, with gaps; equal positions fall back to the course key. */
  position: number;
}

/** A named, ordered list of courses, the same on every device of the account. */
export interface CoursePlaylist {
  id: string;
  name: string;
  /** Badge of the account it belongs to. */
  owner: string;
  courses: PlaylistCourse[];
}

/** At most `COURSE_CLOUD_GROUP_MAX` characters. */
export const PLAYLIST_GROUP = 'ASplay';
export const PLAYLIST_NAME_MAX = 40;
export const PLAYLIST_COURSES_MAX = 100;
/** Room left between two courses, so moving one rewrites only its own note. */
export const POSITION_STEP = 1024;

const PREFIX = 'ASP1';
const SEPARATOR = '|';
const COURSE_PREFIX = 'AS1|';
const PLAYLIST_ID = /^[0-9a-z]{6,12}$/;
const POSITION = /^[0-9a-z]{1,8}$/;

/** Why a change was not made. */
export type PlaylistRefusal =
  | 'no_account'
  | 'not_found'
  | 'name_empty'
  | 'name_too_long'
  | 'invalid_course'
  | 'too_many_courses';

export type PlaylistResult = { ok: true; playlist: CoursePlaylist } | { ok: false; reason: PlaylistRefusal };

export type PlaylistNote =
  | { kind: 'list'; playlistId: string; name: string }
  | { kind: 'deleted'; playlistId: string }
  | { kind: 'course'; playlistId: string; position: number; course: CloudCourse };

type CourseIds = Pick<CloudCourse, 'yanhektId' | 'yanhe2Id'>;

/** One course, by either site's id. */
export const sameCourseIds = (a: CourseIds, b: CourseIds): boolean =>
  (!!a.yanhektId && a.yanhektId === b.yanhektId) || (!!a.yanhe2Id && a.yanhe2Id === b.yanhe2Id);

/** A new playlist's id: its creation time, then a random tail. Ids sort by creation. */
export function newPlaylistId(now = Date.now(), random = Math.random): string {
  const time = Math.floor(now / 1000).toString(36).padStart(6, '0');
  const tail = Math.floor(random() * 36 ** 3).toString(36).padStart(3, '0');
  return time + tail;
}

/** The name as it is stored: one line, no outer spaces. */
export const cleanPlaylistName = (name: string): string => name.replace(/\s+/g, ' ').trim();

/** The note fields of a course. Failed twin searches are not kept in playlists. */
export function playlistCloudCourse(course: PlaylistCourse): CloudCourse {
  return cloudCourseOf({ ...course, yanhe2MissingAt: undefined });
}

export const encodeListTitle = (playlistId: string, name: string): string =>
  [PREFIX, 'L', playlistId, name].join(SEPARATOR);

export const encodeDeletedTitle = (playlistId: string): string => [PREFIX, 'D', playlistId].join(SEPARATOR);

/**
 * The note title of a course in a playlist, at most 80 characters. The number
 * gives way before the course title does; a title is stored whole or not at
 * all. Null when the course has no valid id.
 */
export function encodePlaylistCourseTitle(playlistId: string, position: number, course: CloudCourse): string | null {
  const head = [PREFIX, 'C', playlistId, position.toString(36), ''].join(SEPARATOR);
  const title = course.title.trim();
  const variants: CloudCourse[] = [
    { ...course, title },
    { ...course, title, number: '' },
    { ...course, title: '' },
    { ...course, title: '', number: '' },
  ];
  for (const variant of variants) {
    const encoded = encodeCourseTitle(variant);
    if (!encoded) return null;
    // Too long on its own, it dropped the course title: try without the number.
    if (variant.title && !encoded.endsWith(SEPARATOR + variant.title)) continue;
    const text = head + encoded.slice(COURSE_PREFIX.length);
    if (text.length <= COURSE_CLOUD_TITLE_MAX) return text;
  }
  return null;
}

/** What a note title says; null for any note AutoSlides did not write. */
export function decodePlaylistNote(text: string): PlaylistNote | null {
  const parts = String(text ?? '').split(SEPARATOR);
  const [prefix, kind, playlistId = ''] = parts;
  if (prefix !== PREFIX || !PLAYLIST_ID.test(playlistId)) return null;
  // A name may itself contain the separator.
  if (kind === 'L' && parts.length >= 4) return { kind: 'list', playlistId, name: parts.slice(3).join(SEPARATOR) };
  if (kind === 'D') return { kind: 'deleted', playlistId };
  if (kind !== 'C' || !POSITION.test(parts[3] ?? '')) return null;
  const course = decodeCourseTitle(COURSE_PREFIX + parts.slice(4).join(SEPARATOR));
  return course ? { kind: 'course', playlistId, position: parseInt(parts[3], 36), course } : null;
}
