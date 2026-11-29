/**
 * The Subscribed list's rows and stored sync state. Port of the desktop app's
 * main/platform/pins/pinSnapshots.ts, for Yanhekt courses only: the web has no
 * Yanhe 2.0 playback, so a course only Yanhe 2.0 has is never a row here (its
 * bookmark and note are left as they are, for the desktop app). Pure.
 */
import type { SubscriptionCourseRow } from './api';

/**
 * One subscribed course, snapshotted so it opens without a network hop
 * (classrooms, participants and term are not on the by-id APIs).
 */
export interface SubscribedCourse {
  /** The Yanhekt course id. */
  id: string;
  /** The same course's Yanhe 2.0 id, once known. */
  yanhe2Id?: string;
  /** When a search found no Yanhe 2.0 twin (epoch ms), kept for the notes. */
  yanhe2MissingAt?: number;
  /** Chinese course name: canonical; feeds folder keys once the course is opened. */
  title: string;
  /** English course name, when the API had one. Display only. */
  titleEn?: string;
  /** Registrar number (`kcwybm`). */
  number?: string;
  instructor?: string;
  time?: string;
  classrooms?: { name: string }[];
  participant_count?: number;
  college_name?: string;
  professors?: string[];
  school_year?: string;
  semester?: string;
  imageUrl?: string;
  /** Badge of the account it is subscribed under; absent until that account syncs. */
  owner?: string;
}

const text = (value: unknown): string | undefined => {
  const s = value === null || value === undefined ? '' : String(value).trim();
  return s || undefined;
};

function namesOf(list: Array<{ name?: string } | string> | undefined): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => (typeof p === 'string' ? p : (p?.name ?? '')))
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A Yanhekt subscription list row. */
export function subscribedFromRow(row: SubscriptionCourseRow): SubscribedCourse {
  const professors = Array.isArray(row.professor_names) && row.professor_names.length
    ? row.professor_names.map(String).map((s) => s.trim()).filter(Boolean)
    : namesOf(row.professors);
  return {
    id: String(row.id),
    title: row.name_zh ?? '',
    titleEn: text(row.name_en),
    number: text(row.number),
    instructor: professors.length ? professors.join(', ') : undefined,
    classrooms: row.classrooms?.map((c) => ({ name: c.name })).filter((c) => !!c.name),
    participant_count: row.participant_count,
    college_name: text(row.college_name) ?? text(row.college?.name),
    professors: professors.length ? professors : undefined,
    school_year: text(row.school_year),
    semester: text(row.semester),
    imageUrl: text(row.image_url) ?? text(row.college?.image_url),
  };
}

/**
 * `fresh` over `old`, field by field: a field `fresh` lacks keeps its old
 * value.
 */
export function mergeSubscribed(old: SubscribedCourse, fresh: Partial<SubscribedCourse>): SubscribedCourse {
  const out: SubscribedCourse = { ...old };
  for (const [field, value] of Object.entries(fresh) as [keyof SubscribedCourse, unknown][]) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    (out as unknown as Record<string, unknown>)[field] = value;
  }
  return out;
}

/** Plain JSON copy with the fields in a fixed order, so equal rows compare equal. */
export function plainSubscribed(c: SubscribedCourse): SubscribedCourse {
  return {
    id: String(c.id),
    yanhe2Id: c.yanhe2Id,
    yanhe2MissingAt: c.yanhe2MissingAt,
    title: c.title ?? '',
    titleEn: c.titleEn,
    number: c.number,
    instructor: c.instructor,
    time: c.time,
    classrooms: c.classrooms?.map((r) => ({ name: r.name })),
    participant_count: c.participant_count,
    college_name: c.college_name,
    professors: c.professors ? [...c.professors] : undefined,
    school_year: c.school_year != null ? String(c.school_year) : undefined,
    semester: c.semester != null ? String(c.semester) : undefined,
    imageUrl: c.imageUrl,
    owner: c.owner,
  };
}

/** What a site held after the account's last sync that reached it; null = never. */
export interface SubscribedBase {
  yanhekt: string[] | null;
  /** Bookmarks of courses this list has (a course only Yanhe 2.0 has is not one). */
  yanhe2: string[] | null;
  cloud: string[] | null;
}

/** What the list knows about one bookmark's Yanhekt twin. */
export interface SubscribedTwin {
  /** The Yanhekt course id, or null when Yanhekt has none. */
  yanhektId: string | null;
  /** When it was found out, epoch ms. A null is looked for again after a while. */
  checkedAt: number;
}

/** One account's sync state, as in the desktop app's `pinSyncBase`. */
export interface SubscribedSync {
  /** When a full sync last read the lists, epoch ms; 0 = never. */
  readAt: number;
  base: SubscribedBase;
  /** Twins by Yanhe 2.0 course id. */
  twins: Record<string, SubscribedTwin>;
}

const ids = (value: unknown): string[] | null => (Array.isArray(value) ? value.map(String) : null);

/** A stored state, checked field by field; anything unreadable starts empty. */
export function readSubscribedSync(raw: unknown): SubscribedSync {
  const value = raw && typeof raw === 'object' ? (raw as Partial<SubscribedSync>) : {};
  const base = value.base && typeof value.base === 'object' ? value.base : ({} as Partial<SubscribedBase>);
  const twins: Record<string, SubscribedTwin> = {};
  if (value.twins && typeof value.twins === 'object') {
    for (const [id, twin] of Object.entries(value.twins)) {
      if (!twin || typeof twin !== 'object') continue;
      const yanhektId = typeof twin.yanhektId === 'string' && twin.yanhektId ? twin.yanhektId : null;
      twins[id] = { yanhektId, checkedAt: Number(twin.checkedAt) || 0 };
    }
  }
  return {
    readAt: Number(value.readAt) || 0,
    base: { yanhekt: ids(base.yanhekt), yanhe2: ids(base.yanhe2), cloud: ids(base.cloud) },
    twins,
  };
}
