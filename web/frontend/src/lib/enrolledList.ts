/**
 * The Recorded page's enrolled list, every term: rows and their pure rules
 * (`lib/enrolledRefresh.ts` runs a refresh):
 *
 * - the current term is what Yanhekt's enrolled list says;
 * - earlier terms only ever add up: the stored rows, the account's `enrolled`
 *   course notes, and Yanhe 2.0's My Courses matched to Yanhekt twins.
 *
 * Nothing is ever removed from an earlier term: nothing can end a past
 * enrollment.
 */

/** One stored row: the card fields of a Course, plus the account it is under. */
export interface EnrolledCourse {
  id: string;
  /** The Yanhe 2.0 twin's course id, when known. */
  yanhe2Id?: string;
  title: string;
  titleEn?: string;
  /** Registrar number (`kcwybm`), which links the two sites. */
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
  /** Badge of the account it is enrolled under. */
  owner: string;
}

/** `2026-2027-1` (the key of `getAvailableSemesters`), or '' when not known. */
export function termOf(c: { school_year?: string; semester?: string }): string {
  const year = Number(String(c.school_year ?? '').slice(0, 4));
  const semester = Number(c.semester);
  if (!Number.isInteger(year) || year < 2000 || (semester !== 1 && semester !== 2)) return '';
  return `${year}-${year + 1}-${semester}`;
}

/** A plain copy with the fields in a fixed order, so equal rows compare equal. */
export function plainEnrolled(c: EnrolledCourse): EnrolledCourse {
  return {
    id: String(c.id),
    yanhe2Id: c.yanhe2Id,
    title: c.title ?? '',
    titleEn: c.titleEn,
    number: c.number,
    instructor: c.instructor,
    time: c.time,
    classrooms: c.classrooms?.map((r) => ({ name: r.name })),
    participant_count: c.participant_count,
    college_name: c.college_name,
    professors: c.professors ? [...c.professors] : undefined,
    school_year: c.school_year,
    semester: c.semester,
    imageUrl: c.imageUrl,
    owner: c.owner,
  };
}

/** Newest term first; within a term, the order the courses came in. Drops repeated ids. */
export function orderEnrolled(courses: EnrolledCourse[]): EnrolledCourse[] {
  const seen = new Set<string>();
  return courses
    .map((course, index) => ({ course, index, term: termOf(course) }))
    .sort((a, b) => (a.term === b.term ? a.index - b.index : a.term < b.term ? 1 : -1))
    .map((e) => e.course)
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

export interface ComposeInput {
  /** Yanhekt's enrolled list, or null when it could not be read. */
  current: EnrolledCourse[] | null;
  /** The current term's key, null when it could not be read. */
  currentTerm: string | null;
  /** The account's stored rows. */
  stored: EnrolledCourse[];
  /** Rows from the account's `enrolled` notes. */
  fromCloud: EnrolledCourse[];
}

/**
 * The account's list after one refresh. When Yanhekt could not be read, the
 * stored current term stands in for it; with the term unknown as well, every
 * stored row is kept as it is.
 */
export function composeEnrolled({ current, currentTerm, stored, fromCloud }: ComposeInput): EnrolledCourse[] {
  let term: string;
  let rows: EnrolledCourse[];
  if (current) {
    rows = current;
    term = currentTerm ?? rows.map(termOf).filter(Boolean).sort().pop() ?? '';
  } else {
    term = currentTerm ?? '';
    rows = term ? stored.filter((c) => termOf(c) === term) : [];
  }
  const currentIds = new Set(rows.map((c) => c.id));
  const isPast = (c: EnrolledCourse) => !currentIds.has(c.id) && (!term || termOf(c) !== term);
  const storedIds = new Set(stored.map((c) => c.id));
  const past = [
    ...stored.filter(isPast),
    ...fromCloud.filter((c) => isPast(c) && !storedIds.has(c.id)),
  ];
  return orderEnrolled([...rows, ...past].map(plainEnrolled));
}

/**
 * Every account's stored rows with `owner`'s replaced. Null when nothing
 * changed, so an unchanged refresh writes nothing.
 */
export function replaceOwnRows(
  all: EnrolledCourse[],
  owner: string,
  mine: EnrolledCourse[],
): EnrolledCourse[] | null {
  const before = all.map(plainEnrolled);
  const next = [...orderEnrolled(mine.map((c) => plainEnrolled({ ...c, owner }))), ...before.filter((c) => c.owner !== owner)];
  return JSON.stringify(next) === JSON.stringify(before) ? null : next;
}

/** What the list knows about one Yanhe 2.0 course's Yanhekt twin. */
export interface EnrolledTwin {
  /** The Yanhekt course id, or null when Yanhekt has none. */
  yanhektId: string | null;
  /** When it was found out, epoch ms. A null is looked for again after a while. */
  checkedAt: number;
}

/** One account's Yanhe 2.0 state, as in the desktop app's `enrolledSync`. */
export interface EnrolledSync {
  /** When My Courses was last read in full, epoch ms; 0 = never. */
  aitaReadAt: number;
  /** The current term at that read, '' when not known. A new term reads it again. */
  aitaReadTerm: string;
  /** Twins by Yanhe 2.0 course id. */
  twins: Record<string, EnrolledTwin>;
}

/** A stored state, checked field by field; anything unreadable starts empty. */
export function readEnrolledSync(raw: unknown): EnrolledSync {
  const value = raw && typeof raw === 'object' ? (raw as Partial<EnrolledSync>) : {};
  const twins: Record<string, EnrolledTwin> = {};
  if (value.twins && typeof value.twins === 'object') {
    for (const [id, twin] of Object.entries(value.twins)) {
      if (!twin || typeof twin !== 'object') continue;
      const yanhektId = typeof twin.yanhektId === 'string' && twin.yanhektId ? twin.yanhektId : null;
      twins[id] = { yanhektId, checkedAt: Number(twin.checkedAt) || 0 };
    }
  }
  return {
    aitaReadAt: Number(value.aitaReadAt) || 0,
    aitaReadTerm: typeof value.aitaReadTerm === 'string' ? value.aitaReadTerm : '',
    twins,
  };
}
