import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CourseData, CourseListResponse } from "../lib/api";
import { __resetLookupInflightForTests, lookupCourseById } from "./lookupCourseById";

const row = (id: string): CourseData => ({
  id,
  name_zh: "示例课程",
  professors: ["示例教师"],
  classrooms: [{ name: "示例教室" }],
  school_year: "2026-2027",
  semester: "1",
  college_name: "示例学院",
  participant_count: 30,
});

const list = (rows: CourseData[]): CourseListResponse => ({ data: rows, current_page: 1, last_page: 1, per_page: 16, total: rows.length });

describe("lookupCourseById", () => {
  beforeEach(() => __resetLookupInflightForTests());

  it("asks the list with the id and all semesters for a course not known to be earlier", async () => {
    const fetchList = vi.fn(async () => list([row("7")]));
    const isEarlier = vi.fn(async () => false);
    const course = await lookupCourseById("tok", "7", { term: "2026-2027-1", fetchList, isEarlier });
    expect(course?.classrooms).toEqual([{ name: "示例教室" }]);
    expect(isEarlier).toHaveBeenCalledWith("7", "tok", "2026-2027-1");
    expect(fetchList).toHaveBeenCalledWith("tok", { keyword: "7", semesters: [], page: 1, pageSize: 16 });
  });

  it("asks nothing for an earlier term's course (the lists hold the current term only)", async () => {
    const fetchList = vi.fn(async () => list([row("7")]));
    expect(await lookupCourseById("tok", "7", { term: "2025-2026-2", fetchList, isEarlier: async () => true })).toBeNull();
    expect(fetchList).not.toHaveBeenCalled();
  });

  it("is null without a token or id, and on a failed list", async () => {
    const isEarlier = async () => false;
    expect(await lookupCourseById("", "7", { isEarlier })).toBeNull();
    expect(await lookupCourseById("tok", "", { isEarlier })).toBeNull();
    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    expect(await lookupCourseById("tok", "7", { fetchList: failing, isEarlier })).toBeNull();
  });
});
