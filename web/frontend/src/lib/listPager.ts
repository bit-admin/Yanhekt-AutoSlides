/**
 * Page sizes for the lists that load as you scroll (Live, Search).
 *
 * The first page is small so it arrives fast, and later pages grow so a long
 * scroll costs few requests: 18, 18, 36, 72, then 72 each. Two rules hold:
 * - every size is a multiple of 6, so the 3-, 2- and 1-column grids never show
 *   a part-filled row before the end of the list;
 * - Yanhekt takes a page number, not an offset, so each size divides the number
 *   of rows asked for before it. Otherwise rows would be skipped or repeated.
 */
export const FIRST_PAGE_SIZE = 18;
export const MAX_PAGE_SIZE = 72;

/** After a failed page, scrolling asks again only once this much time has passed. */
export const RETRY_AFTER_MS = 3000;

export interface PageRequest {
  page: number;
  pageSize: number;
  /** Rows before this page. */
  offset: number;
}

/** The page that follows `offset` rows already asked for. */
export function pageAfter(offset: number): PageRequest {
  const pageSize = Math.min(Math.max(offset, FIRST_PAGE_SIZE), MAX_PAGE_SIZE);
  return { page: offset / pageSize + 1, pageSize, offset };
}

/** Where one list has got to. A page that fails leaves it unmoved, so the same page is asked for again. */
export function createListPager() {
  // Counts rows asked for, not rows received, so the sizes above always line up.
  let offset = 0;
  let more = false;
  let failedAt: number | null = null;

  return {
    reset(): void {
      offset = 0;
      more = false;
      failedAt = null;
    },
    next: (): PageRequest => pageAfter(offset),
    /** `request` has arrived; `hasMore` says whether the list goes on after it. */
    loaded(request: PageRequest, hasMore: boolean): void {
      offset = request.offset + request.pageSize;
      more = hasMore;
      failedAt = null;
    },
    failed(): void {
      failedAt = Date.now();
    },
    canLoadMore: (): boolean => more && (failedAt === null || Date.now() - failedAt >= RETRY_AFTER_MS),
  };
}

/**
 * `more` appended to `list`, without rows already there: a list can shift
 * between two requests (a broadcast ends), and the grid is keyed by id.
 */
export function appendNew<T extends { id: string }>(list: T[], more: T[]): T[] {
  const seen = new Set(list.map((row) => row.id));
  return [...list, ...more.filter((row) => !seen.has(row.id) && !!seen.add(row.id))];
}

/** Whether a scroller has less than one screen left below, the point to ask for the next page. */
export function nearEnd(el: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">): boolean {
  return el.scrollHeight - el.scrollTop <= el.clientHeight * 2;
}
