// Which courses are from an earlier term, so Yanhekt refuses everything about
// them except the signed-in `/v1` session list (./errors.ts `isExpiredCode`).
//
// Decision: a course is "earlier" when
//   1. this run already saw an expiry answer for it (any endpoint), or
//   2. its term is before the current term. Its term is the caller's (a
//      course page knows it from the course detail), else the course index on
//      this computer's. The current term comes from `currentTermKey`.
// Unknown (no term anywhere, or the current term cannot be had): not earlier,
// so the usual order runs, and the first refusal marks it (rule 1). Marking
// costs one refused request at most per course per run.
import type { LocalCourseFacts } from './localFacts';

export class CourseTerms {
  /** Courses known to be from an earlier term in this run. */
  private readonly earlier = new Set<string>();

  constructor(
    /** The current term key (`2026-2027-1`), null when unknown. */
    private readonly currentTermKey: () => Promise<string | null>,
    /** The course index on this computer (main.ts hands it in later). */
    private readonly localFacts: () => LocalCourseFacts,
  ) {}

  async isEarlier(courseId: string, term?: string | null): Promise<boolean> {
    const id = String(courseId);
    if (this.earlier.has(id)) return true;
    const known = term ?? (await this.localFacts().course(id).catch(() => null))?.term ?? null;
    if (!known) return false;
    const current = await this.currentTermKey();
    // Term keys compare as strings: `2025-2026-2` < `2026-2027-1`.
    if (current === null || known >= current) return false;
    this.earlier.add(id);
    return true;
  }

  /** An expiry answer (or a refusal on the way) names this course: remember it for the run. */
  mark(courseId: string | null | undefined): void {
    if (courseId) this.earlier.add(String(courseId));
  }
}
