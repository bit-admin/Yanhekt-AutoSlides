/**
 * Yanhe 2.0 「我的收藏」: the account's course bookmarks, which subscriptions
 * sync with. Port of the parsers in the desktop app's
 * main/platform/yanhe2/yanhe2Bookmarks.ts. Pure.
 *
 * - The list returns every term, unlike Yanhekt's subscription list.
 * - A row names the course but carries no registrar number and no term;
 *   those come from `get-course-detail`.
 * - Adding a bookmark that exists answers `err: 201` (重复收藏) and changes
 *   nothing, so it counts as done. Removing is safe to repeat.
 */

/** One bookmark, as much as a subscription needs. */
export interface Yanhe2Bookmark {
  courseId: string;
  title: string;
}

const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value).trim());

function envelopeData(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object') return null;
  const result = (body as { result?: unknown }).result;
  if (!result || typeof result !== 'object') return null;
  const { err, data } = result as { err?: unknown; data?: unknown };
  if (Number(err) !== 200 || !data || typeof data !== 'object') return null;
  return data as Record<string, unknown>;
}

/** One page of the list; null when the answer is not the expected shape. */
export function parseBookmarkPage(body: unknown): { rows: Yanhe2Bookmark[]; count: number; total: number } | null {
  const data = envelopeData(body);
  if (!data || !Array.isArray(data.models)) return null;
  const rows: Yanhe2Bookmark[] = [];
  for (const raw of data.models) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const courseId = str(row.course_id);
    if (!/^\d{1,12}$/.test(courseId)) continue;
    rows.push({ courseId, title: str(row.course_title) });
  }
  return { rows, count: data.models.length, total: Number(data.total) || 0 };
}

/** True when a bookmark add or remove went through (or had nothing to do). */
export function parseBookmarkWrite(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const result = (body as { result?: unknown }).result;
  if (!result || typeof result !== 'object') return false;
  const err = Number((result as { err?: unknown }).err);
  // 201: already bookmarked.
  return err === 200 || err === 201;
}
