import { afterEach, describe, expect, it, vi } from "vitest";
import { appendNew, createListPager, nearEnd, pageAfter, RETRY_AFTER_MS } from "./listPager";

afterEach(() => vi.useRealTimers());

describe("page sizes", () => {
  it("grow from 18 to 72, then stay there", () => {
    const pager = createListPager();
    const sizes: number[] = [];
    for (let i = 0; i < 6; i++) {
      const request = pager.next();
      sizes.push(request.pageSize);
      pager.loaded(request, true);
    }
    expect(sizes).toEqual([18, 18, 36, 72, 72, 72]);
  });

  it("cover every row once, in order, in whole rows of 3 and 2", () => {
    let offset = 0;
    for (let i = 0; i < 20; i++) {
      const { page, pageSize } = pageAfter(offset);
      expect(Number.isInteger(page)).toBe(true);
      expect((page - 1) * pageSize).toBe(offset);
      expect(pageSize % 6).toBe(0);
      offset += pageSize;
    }
  });
});

describe("createListPager", () => {
  it("has nothing more to load before the first page, after the last one, or after a reset", () => {
    const pager = createListPager();
    expect(pager.canLoadMore()).toBe(false);
    pager.loaded(pager.next(), true);
    expect(pager.canLoadMore()).toBe(true);
    pager.loaded(pager.next(), false);
    expect(pager.canLoadMore()).toBe(false);
    pager.reset();
    expect(pager.canLoadMore()).toBe(false);
    expect(pager.next()).toEqual({ page: 1, pageSize: 18, offset: 0 });
  });

  it("asks for a failed page again, after a pause", () => {
    vi.useFakeTimers();
    const pager = createListPager();
    pager.loaded(pager.next(), true);
    const wanted = pager.next();
    pager.failed();
    expect(pager.canLoadMore()).toBe(false);
    vi.advanceTimersByTime(RETRY_AFTER_MS);
    expect(pager.canLoadMore()).toBe(true);
    expect(pager.next()).toEqual(wanted);
  });
});

it("appendNew drops rows already in the list and repeats within the page", () => {
  const rows = (...ids: string[]) => ids.map((id) => ({ id }));
  expect(appendNew(rows("1", "2"), rows("2", "3", "3", "4"))).toEqual(rows("1", "2", "3", "4"));
});

it("nearEnd is true with one screen or less below", () => {
  expect(nearEnd({ scrollHeight: 3000, scrollTop: 999, clientHeight: 1000 })).toBe(false);
  expect(nearEnd({ scrollHeight: 3000, scrollTop: 1000, clientHeight: 1000 })).toBe(true);
});
