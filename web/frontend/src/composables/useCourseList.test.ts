import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const getPersonalLiveList = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({ getPersonalLiveList }));
vi.mock("../stores/authStore", () => ({ authStore: { token: { value: "t" }, userId: { value: "u" } } }));
vi.mock("./courseSelection", () => ({ openCourse: vi.fn() }));
vi.mock("../i18n", () => ({ localeTag: () => "en-US" }));
vi.mock("./enrolledCourses", () => ({ refreshEnrolledCourses: vi.fn(), storedEnrolledCourses: vi.fn() }));
vi.mock("./subscribedCourses", () => ({}));
vi.mock("./coursePlaylists", () => ({}));

import { RETRY_AFTER_MS } from "../lib/listPager";
import { useCourseList } from "./useCourseList";

const TOTAL = 100;
const answer = (_token: string, page: number, pageSize: number) => {
  const start = (page - 1) * pageSize;
  const length = Math.max(0, Math.min(pageSize, TOTAL - start));
  return Promise.resolve({
    data: Array.from({ length }, (_, i) => ({ id: start + i + 1, title: "x" })),
    current_page: page,
    last_page: Math.ceil(TOTAL / pageSize),
  });
};

describe("useCourseList, live", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    getPersonalLiveList.mockReset().mockImplementation(answer);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("loads the whole list once, in growing pages, then stops", async () => {
    const list = useCourseList({ mode: ref("live"), t: (k) => k });
    await list.fetchPersonalCourses();
    for (let i = 0; i < 6; i++) await list.loadMore();
    expect(getPersonalLiveList.mock.calls.map((c) => c[2])).toEqual([18, 18, 36, 72]);
    expect(list.courses.value.map((c) => c.id)).toEqual(Array.from({ length: TOTAL }, (_, i) => String(i + 1)));
  });

  it("keeps the cards when a later page fails, and asks for that page again", async () => {
    const list = useCourseList({ mode: ref("live"), t: (k) => k });
    await list.fetchPersonalCourses();
    getPersonalLiveList.mockRejectedValueOnce(new Error("down"));
    await list.loadMore();
    expect(list.courses.value).toHaveLength(18);
    expect(list.errorMessage.value).toBe("down");

    await list.loadMore();
    expect(getPersonalLiveList).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RETRY_AFTER_MS);
    await list.loadMore();
    expect(list.courses.value).toHaveLength(36);
    expect(list.errorMessage.value).toBe("");
  });
});
