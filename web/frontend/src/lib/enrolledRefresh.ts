/**
 * One refresh of an account's enrolled list. Port of the desktop app's
 * EnrolledCoursesService, with the same storage rules and its network calls
 * passed in, so it runs under test:
 *
 * 1. the current term: Yanhekt's enrolled list (the list shown is the stored
 *    one when it cannot be read);
 * 2. earlier terms from the stored rows and the `enrolled` notes;
 * 3. Yanhe 2.0's My Courses, read when the term changes and otherwise once a
 *    month (its earlier terms never change). Twins come from the stored rows
 *    and the notes first; only a course no one has matched costs a lookup;
 * 4. the notes are written back with what this run learned, a course with no
 *    twin included (Yanhe 2.0 id only), so no other device looks for it.
 *
 * The caller decides how often a refresh runs; each one reads the notes once.
 */
import { cloudCourseOf, type CloudCourse } from './courseCloud';
import type { CloudSnapshot } from './courseCloudStore';
import {
  composeEnrolled,
  orderEnrolled,
  plainEnrolled,
  termOf,
  type EnrolledCourse,
  type EnrolledSync,
} from './enrolledList';
import type { Yanhe2Course } from './yanhe2Courses';

/** Within one term, My Courses is read again after this long. */
export const AITA_REREAD_MS = 30 * 24 * 60 * 60 * 1000;
/** A course Yanhekt did not have is looked for again after this long. */
export const MISSING_RECHECK_MS = 30 * 24 * 60 * 60 * 1000;
/** Earlier-term rows without a teacher, filled in per refresh. */
const MAX_DETAIL_LOOKUPS = 12;
/** During a long fill, the list is written after this many new courses. */
const WRITE_EVERY = 4;

/** A Yanhe 2.0 read: the data, or why not (`rejected` = the session was refused). */
export type Yanhe2Read<T> = { kind: 'ok'; data: T } | { kind: 'rejected' | 'network' | 'failed' };

/** A twin lookup: found, none on Yanhekt, or no answer (tried again later). */
export type TwinLookup = { kind: 'found'; course: EnrolledCourse } | { kind: 'missing' } | { kind: 'unknown' };

export interface EnrolledRefreshDeps {
  /** Yanhekt's enrolled list (current term), or null when it could not be read. */
  fetchCurrent(): Promise<EnrolledCourse[] | null>;
  /** The current term's key, null when not known. */
  currentTerm(): Promise<string | null>;
  /** The `enrolled` notes; throws when they could not be read whole. Absent: Course notes are not used. */
  readNotes?(): Promise<CloudSnapshot>;
  writeNotes?(wanted: CloudCourse[], snapshot: CloudSnapshot): Promise<void>;
  /** Fill a thin row in place (title, teacher, cover). */
  fillDetail(row: EnrolledCourse): Promise<void>;
  /** Yanhe 2.0, when the account has a session. */
  yanhe2?: {
    myCourses(): Promise<Yanhe2Read<Yanhe2Course[]>>;
    course(courseId: string): Promise<Yanhe2Read<Yanhe2Course>>;
    /** The Yanhekt course with this registrar number in that term. */
    findTwin(number: string, term: string): Promise<TwinLookup>;
  };
  readRows(): EnrolledCourse[];
  /** Replace the account's stored rows. */
  writeRows(rows: EnrolledCourse[]): void;
  readSync(): EnrolledSync;
  writeSync(sync: EnrolledSync): void;
  now(): number;
  /** Rows already filled on this page, so a failed fill is not repeated per refresh. */
  filled: Set<string>;
}

export interface EnrolledRefreshResult {
  /** False when Yanhekt's list could not be read. */
  ok: boolean;
  /** The account's list after the first phase (current term, stored rows, notes). */
  courses: EnrolledCourse[];
  /** The rest of the run (Yanhe 2.0, the notes write-back); the list is stored as it fills. */
  done: Promise<void>;
}

const shown = (rows: EnrolledCourse[]): EnrolledCourse[] => orderEnrolled(rows.filter((c) => c.title).map(plainEnrolled));

export async function refreshEnrolled(owner: string, deps: EnrolledRefreshDeps): Promise<EnrolledRefreshResult> {
  // ---------- current term, from Yanhekt; earlier terms from the rows and notes ----------
  const [current, tag] = await Promise.all([deps.fetchCurrent(), deps.currentTerm()]);
  const stored = deps.readRows();
  const sync = deps.readSync();
  const yanhe2IdOf = (yanhektId: string): string | undefined =>
    Object.entries(sync.twins).find(([, t]) => t.yanhektId === yanhektId)?.[0];
  const currentRows = current?.map((c) => ({ ...c, owner, yanhe2Id: c.yanhe2Id ?? yanhe2IdOf(c.id) })) ?? null;

  let snapshot: CloudSnapshot | null = null;
  if (deps.readNotes) {
    try {
      snapshot = await deps.readNotes();
    } catch {
      snapshot = null;
    }
  }
  const notes = snapshot?.notes.map((n) => n.course) ?? [];
  const known = new Map(stored.map((c) => [c.id, c]));
  const fromCloud = notes
    .filter((n) => n.yanhektId)
    .map((n) => known.get(n.yanhektId) ?? plainEnrolled({
      id: n.yanhektId,
      yanhe2Id: n.yanhe2Id || undefined,
      title: n.title,
      number: n.number || undefined,
      school_year: n.school_year || undefined,
      semester: n.semester || undefined,
      owner,
    }));

  const composed = composeEnrolled({ current: currentRows, currentTerm: tag, stored, fromCloud });
  const currentTerm = tag ?? (currentRows ? currentRows.map(termOf).filter(Boolean).sort().pop() ?? '' : '');
  const isCurrent = (c: { school_year?: string; semester?: string }) => !!currentTerm && termOf(c) === currentTerm;
  await fillThin(composed.filter((c) => !isCurrent(c)), owner, deps);
  const first = shown(composed);
  deps.writeRows(first);

  const done = (async () => {
    const noTwin = await matchYanhe2(owner, deps, { current: composed.filter(isCurrent), past: first.filter((c) => !isCurrent(c)), notes, currentTerm, sync });
    // The notes only take what a run that read Yanhekt knows.
    if (snapshot && currentRows && deps.writeNotes) {
      const wanted = [...deps.readRows().map(cloudCourseOf), ...noTwin];
      for (const { course } of snapshot.notes) {
        if (!isCurrent(course)) wanted.push(course);
      }
      try {
        await deps.writeNotes(wanted, snapshot);
      } catch {
        // Written with the next refresh.
      }
    }
  })();
  return { ok: currentRows !== null, courses: first, done };
}

async function fillThin(rows: EnrolledCourse[], owner: string, deps: EnrolledRefreshDeps): Promise<void> {
  let budget = MAX_DETAIL_LOOKUPS;
  for (const row of rows) {
    if (row.title && row.instructor) continue;
    const key = `${owner}:${row.id}`;
    if (deps.filled.has(key)) continue;
    if (budget-- <= 0) break;
    deps.filled.add(key);
    try {
      await deps.fillDetail(row);
    } catch {
      // Shown with what the note holds.
    }
  }
}

/**
 * Step 3. Returns the earlier-term courses found to have no Yanhekt twin, as
 * notes to write.
 */
async function matchYanhe2(
  owner: string,
  deps: EnrolledRefreshDeps,
  input: { current: EnrolledCourse[]; past: EnrolledCourse[]; notes: CloudCourse[]; currentTerm: string; sync: EnrolledSync },
): Promise<CloudCourse[]> {
  const { current, past, notes, currentTerm, sync } = input;
  const yanhe2 = deps.yanhe2;
  if (!yanhe2) return [];
  const now = deps.now();
  const due = !sync.aitaReadAt || (!!currentTerm && sync.aitaReadTerm !== currentTerm) || now - sync.aitaReadAt >= AITA_REREAD_MS;
  if (!due) return [];
  const mine = await yanhe2.myCourses();
  if (mine.kind !== 'ok') return [];

  // The current term's courses are on Yanhekt's list: joined by number for
  // free, so they need no lookup once the term is over.
  const byNumber = new Map(current.filter((c) => c.number).map((c) => [c.number as string, c]));
  for (const course of mine.data) {
    const hit = course.courseCode ? byNumber.get(course.courseCode) : undefined;
    if (hit) {
      sync.twins[course.courseId] = { yanhektId: hit.id, checkedAt: now };
      hit.yanhe2Id = course.courseId;
    }
  }

  const termOfAita = (c: Yanhe2Course) => termOf({ school_year: c.schoolYear, semester: c.semester });
  const earlier = mine.data.filter((c) => !currentTerm || termOfAita(c) !== currentTerm);
  // Twins already known elsewhere: the stored rows, then the notes (a note's
  // title carries both ids, or only the Yanhe 2.0 one when its writer found no twin).
  for (const row of [...current, ...past]) {
    if (row.yanhe2Id && !sync.twins[row.yanhe2Id]) sync.twins[row.yanhe2Id] = { yanhektId: row.id, checkedAt: now };
  }
  for (const note of notes) {
    if (note.yanhe2Id && !sync.twins[note.yanhe2Id]) sync.twins[note.yanhe2Id] = { yanhektId: note.yanhektId || null, checkedAt: now };
  }

  const known = new Map([...past, ...current].map((c) => [c.id, c]));
  const resolved = new Map<string, EnrolledCourse>();
  const queue: Yanhe2Course[] = [];
  for (const course of earlier) {
    const twin = sync.twins[course.courseId];
    if (twin?.yanhektId) {
      const row = known.get(twin.yanhektId);
      if (row) resolved.set(course.courseId, { ...row, yanhe2Id: course.courseId });
      else queue.push(course);
    } else if (!twin || now - twin.checkedAt > MISSING_RECHECK_MS) {
      queue.push(course);
    }
  }

  const assemble = (): EnrolledCourse[] => {
    const seen = new Set(current.map((c) => c.id));
    const rows = [...current];
    for (const course of earlier) {
      const row = resolved.get(course.courseId);
      if (row && !seen.has(row.id)) {
        seen.add(row.id);
        rows.push(row);
      }
    }
    // Earlier terms stay even if My Courses lacks them.
    for (const row of past) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        rows.push(row);
      }
    }
    return shown(rows);
  };
  deps.writeRows(assemble());
  deps.writeSync(sync);

  let unknown = 0;
  let unwritten = 0;
  for (const course of queue) {
    const found = await lookUp(course, yanhe2);
    if (found.kind === 'unknown') {
      unknown++;
      continue;
    }
    sync.twins[course.courseId] = { yanhektId: found.kind === 'found' ? found.course.id : null, checkedAt: deps.now() };
    if (found.kind === 'found') {
      resolved.set(course.courseId, plainEnrolled({ ...found.course, yanhe2Id: course.courseId, owner }));
      if (++unwritten >= WRITE_EVERY) {
        unwritten = 0;
        deps.writeRows(assemble());
        deps.writeSync(sync);
      }
    }
  }
  deps.writeRows(assemble());
  // A lookup that could not be answered is tried at the next refresh, not next month.
  if (!unknown) {
    sync.aitaReadAt = now;
    sync.aitaReadTerm = currentTerm;
  }
  deps.writeSync(sync);

  return earlier
    .filter((c) => sync.twins[c.courseId]?.yanhektId === null)
    .map((c) => ({ yanhektId: '', yanhe2Id: c.courseId, school_year: c.schoolYear, semester: c.semester, number: c.courseCode, title: c.title, noYanhekt: true }));
}

/** The Yanhekt course with this Yanhe 2.0 course's registrar number. */
async function lookUp(course: Yanhe2Course, yanhe2: NonNullable<EnrolledRefreshDeps['yanhe2']>): Promise<TwinLookup> {
  let code = course.courseCode;
  let term = termOf({ school_year: course.schoolYear, semester: course.semester });
  // My Courses often leaves the number out; the course's own detail has it.
  if (!code) {
    const detail = await yanhe2.course(course.courseId);
    if (detail.kind !== 'ok') return { kind: 'unknown' };
    code = detail.data.courseCode;
    term = term || termOf({ school_year: detail.data.schoolYear, semester: detail.data.semester });
  }
  if (!code || !term) return { kind: 'missing' };
  return yanhe2.findTwin(code, term);
}
