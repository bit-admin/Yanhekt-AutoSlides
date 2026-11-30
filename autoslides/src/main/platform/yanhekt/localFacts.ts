/** A course as the course index on this computer knows it. */
export interface IndexedCourseHint {
  id: string;
  /** Canonical Chinese name. */
  name: string;
  number: string | null;
  teachers: string[];
  /** `2025-2026-1`. */
  term: string | null;
}

/**
 * The course index on this computer, for courses Yanhekt no longer describes
 * (earlier terms). The online Index has no session lookup, so only the local
 * copy can map a session to its course. `CourseLookup.localFacts()` is the
 * real one; until main.ts hands it in, both answer null.
 */
export interface LocalCourseFacts {
  courseOfSession(sessionId: string): Promise<IndexedCourseHint | null>;
  course(courseId: string): Promise<IndexedCourseHint | null>;
}

export const NO_LOCAL_FACTS: LocalCourseFacts = { courseOfSession: async () => null, course: async () => null };

/** `2025-2026-1` → `['2025-2026', 1]`; empty for anything else. */
export function splitTerm(term: string | null | undefined): { school_year?: string; semester?: number } {
  const m = /^(\d{4}-\d{4})-([12])$/.exec(term ?? '');
  return m ? { school_year: m[1], semester: Number(m[2]) } : {};
}
