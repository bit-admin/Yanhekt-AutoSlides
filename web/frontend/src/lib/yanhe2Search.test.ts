import { describe, expect, it } from "vitest";
import type { Yanhe2Fetched } from "./yanhe2Api";
import {
  findCourseByCode,
  parseCourseSearch,
  parseTerms,
  pickCourseByCode,
  type Yanhe2CourseSearchPage,
  type Yanhe2SearchReader,
} from "./yanhe2Search";

// Port of the desktop app's yanhe2Search.test.ts; fabricated ids and names.
const term = (id: unknown, extra: Record<string, unknown> = {}) => ({
  id,
  term_name: "2026-2027-1",
  year: "2026-2027",
  season: "1",
  current: false,
  ...extra,
});

const row = (id: unknown, extra: Record<string, unknown> = {}) => ({
  id,
  title: "泛函分析",
  realname: "teacher",
  kcwybm: "20262027110099010101",
  course_code: "20262027110099010101",
  information: '{"kcdm":"100990101","kkxn":"2026-2027","kkxq":"1","kcwybm":"20262027110099010101"}',
  term: "_42_",
  term_name: "2026-2027-1",
  ...extra,
});

const searchBody = (list: unknown, total: unknown = "1") => ({ code: 0, msg: "success", data: { total, list } });

describe("parseTerms", () => {
  it("reads fall and spring terms, and the running one", () => {
    expect(parseTerms({
      code: 0,
      total: "2",
      list: [term(42, { current: true }), term(38, { term_name: "2025-2026-2", year: "2025-2026", season: "2" })],
    })).toEqual([
      { id: 42, name: "2026-2027-1", schoolYear: 2026, semester: 1, current: true },
      { id: 38, name: "2025-2026-2", schoolYear: 2025, semester: 2, current: false },
    ]);
  });

  it("leaves out the trial term and unusable rows, and refuses another envelope", () => {
    expect(parseTerms({ code: 0, list: [term(14, { term_name: "2021-2022试用", season: "试用" })] })).toEqual([]);
    expect(parseTerms({ code: 0, list: [term("x"), term(0), term(7, { term_name: "" }), null] })).toEqual([]);
    expect(parseTerms({ code: -1, msg: "no" })).toBeNull();
  });
});

describe("parseCourseSearch", () => {
  it("reads a row, with the string total", () => {
    expect(parseCourseSearch(searchBody([row("200101")], "8"))).toEqual({
      total: 8,
      courses: [{ courseId: "200101", title: "泛函分析", schoolYear: "2026-2027", semester: "1", courseCode: "20262027110099010101" }],
    });
  });

  it("takes course_code when a hand-made row has no kcwybm, and the term off its name", () => {
    const parsed = parseCourseSearch(searchBody([
      row("150301", { kcwybm: "", course_code: "hand_1700000000_123", information: "" }),
      row("150201", { information: '{"zhiyuan_id":788}', term_name: "2025-2026-1" }),
    ]));
    expect(parsed?.courses[0]).toMatchObject({ courseCode: "hand_1700000000_123", schoolYear: "2026-2027" });
    expect(parsed?.courses[1]).toMatchObject({ schoolYear: "2025-2026", semester: "1" });
  });

  it("answers no match with an empty page, and refuses another shape", () => {
    expect(parseCourseSearch(searchBody([], "0"))).toEqual({ courses: [], total: 0 });
    expect(parseCourseSearch(searchBody([row("abc")], "1"))).toEqual({ courses: [], total: 1 });
    expect(parseCourseSearch({ code: 0, data: [] })).toBeNull();
  });
});

describe("findCourseByCode", () => {
  const KEY = { courseCode: "K-1", title: "大学物理实验", teachers: ["teacher-a", "teacher-b"], termName: "2026-2027-1" };

  /** Answers each search from its query; records the searches made. */
  const serve = (answer: (keyword: string, page: number) => unknown) => {
    const searches: string[] = [];
    const reader: Yanhe2SearchReader = {
      terms: async () => ({ kind: "ok", data: parseTerms({ code: 0, list: [term(42, { current: true })] }) ?? [] }),
      search: async (query, pageSize): Promise<Yanhe2Fetched<Yanhe2CourseSearchPage>> => {
        searches.push(`${query.keyword}#${query.page}@${query.termId}/${pageSize}`);
        const data = parseCourseSearch(answer(query.keyword, query.page));
        return data ? { kind: "ok", data } : { kind: "failed" };
      },
    };
    return { reader, searches };
  };

  it("takes the one row with that number, never two", () => {
    const a = { courseId: "1", courseCode: "K-1" } as never;
    const b = { courseId: "2", courseCode: "K-2" } as never;
    expect(pickCourseByCode([a, b], "K-1")).toBe(a);
    expect(pickCourseByCode([a, a], "K-1")).toBeNull();
    expect(pickCourseByCode([a, b], "")).toBeNull();
  });

  it("finds it by name in the course term with one search", async () => {
    const { reader, searches } = serve(() => searchBody([row("7", { kcwybm: "K-0" }), row("8", { kcwybm: "K-1" })], "2"));
    expect(await findCourseByCode(reader, KEY)).toMatchObject({ kind: "ok", data: { courseId: "8" } });
    expect(searches).toEqual(["大学物理实验#1@42/200"]);
  });

  it("says none when the name is not there, without reading further", async () => {
    const { reader, searches } = serve(() => searchBody([row("7", { kcwybm: "K-0" })], "1"));
    expect(await findCourseByCode(reader, KEY)).toEqual({ kind: "ok", data: null });
    expect(searches).toHaveLength(1);
  });

  it("tries the teachers before paging through a name with many sections", async () => {
    const { reader, searches } = serve((keyword) =>
      keyword === "teacher-b"
        ? searchBody([row("9", { kcwybm: "K-1" })], "1")
        : searchBody([row("7", { kcwybm: "K-0" })], keyword === KEY.title ? "2024" : "1"));
    expect(await findCourseByCode(reader, KEY)).toMatchObject({ kind: "ok", data: { courseId: "9" } });
    expect(searches).toEqual(["大学物理实验#1@42/200", "teacher-a#1@42/200", "teacher-b#1@42/200"]);
  });

  it("reads on through the name up to the cap", async () => {
    const { reader, searches } = serve(() => searchBody([row("7", { kcwybm: "K-0" })], "99999"));
    expect(await findCourseByCode(reader, KEY)).toEqual({ kind: "ok", data: null });
    // The first page, two teachers, then pages 2–10.
    expect(searches).toHaveLength(12);
  });

  it("searches every term when aita does not list the course term", async () => {
    const { reader, searches } = serve(() => searchBody([row("8", { kcwybm: "K-1" })], "1"));
    await findCourseByCode(reader, { ...KEY, termName: "2019-2020-1" });
    expect(searches).toEqual(["大学物理实验#1@null/200"]);
  });

  it("asks nothing without a number or a name, and passes a failure on", async () => {
    const { reader, searches } = serve(() => searchBody([]));
    expect(await findCourseByCode(reader, { ...KEY, courseCode: "" })).toEqual({ kind: "ok", data: null });
    expect(searches).toEqual([]);
    const failing = serve(() => ({ code: -1 }));
    expect(await findCourseByCode(failing.reader, KEY)).toEqual({ kind: "failed" });
  });
});
