import { beforeEach, describe, expect, it, vi } from "vitest";

// Fabricated ids and names throughout.
const mocks = vi.hoisted(() => ({
  searchIndex: vi.fn(),
  getCourseList: vi.fn(),
  isEarlierTermCourse: vi.fn(),
  findYanhe2CourseByCode: vi.fn(),
}));

vi.mock("../lib/indexApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/indexApi")>()),
  searchIndex: mocks.searchIndex,
}));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  getCourseList: mocks.getCourseList,
  isEarlierTermCourse: mocks.isEarlierTermCourse,
}));
vi.mock("../lib/yanhe2Api", () => ({ findYanhe2CourseByCode: mocks.findYanhe2CourseByCode }));

const { findYanhe2Twin } = await import("./courseTwins");
const { IndexError } = await import("../lib/indexApi");

const AITA = { courseId: "9101", title: "泛函分析", schoolYear: "2026-2027", semester: "1", courseCode: "N-101" };
const indexRow = (id: number, number: string | null) =>
  ({ id, name: "泛函分析", number, term: "2025-2026-2", teachers: ["Dr. A"], sessionCount: 3 });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findYanhe2CourseByCode.mockResolvedValue({ kind: "ok", data: AITA });
  mocks.searchIndex.mockResolvedValue({ total: 0, results: [] });
  mocks.getCourseList.mockResolvedValue({ data: [] });
  mocks.isEarlierTermCourse.mockResolvedValue(false);
});

describe("findYanhe2Twin", () => {
  it("searches aita with what the row already has, asking Yanhekt nothing", async () => {
    const row = { id: "101", title: "泛函分析", number: "N-101", professors: ["Dr. A"], school_year: "2026-2027", semester: "1" };
    expect(await findYanhe2Twin(row, "tok", "jwt")).toEqual({ kind: "found", course: AITA });
    expect(mocks.findYanhe2CourseByCode).toHaveBeenCalledWith("jwt", {
      courseCode: "N-101", title: "泛函分析", teachers: ["Dr. A"], termName: "2026-2027-1",
    });
    expect(mocks.searchIndex).not.toHaveBeenCalled();
    expect(mocks.getCourseList).not.toHaveBeenCalled();
  });

  it("takes the number from the Index by id, in any term", async () => {
    mocks.searchIndex.mockResolvedValue({ total: 2, results: [indexRow(1010, "N-X"), indexRow(101, "N-101")] });
    await findYanhe2Twin({ id: "101" }, "tok", "jwt");
    expect(mocks.searchIndex).toHaveBeenCalledWith("101", null);
    expect(mocks.findYanhe2CourseByCode).toHaveBeenCalledWith("jwt", {
      courseCode: "N-101", title: "泛函分析", teachers: ["Dr. A"], termName: "2025-2026-2",
    });
    expect(mocks.getCourseList).not.toHaveBeenCalled();
  });

  it("falls back to Yanhekt's list when the Index has no number", async () => {
    mocks.searchIndex.mockRejectedValue(new IndexError("network", "offline"));
    mocks.getCourseList.mockResolvedValue({
      data: [{ id: 101, name_zh: "泛函分析", number: 202620271, professors: ["Dr. A"], school_year: "2026-2027", semester: "1" }],
    });
    await findYanhe2Twin({ id: "101" }, "tok", "jwt");
    expect(mocks.findYanhe2CourseByCode).toHaveBeenCalledWith("jwt", expect.objectContaining({ courseCode: "202620271", termName: "2026-2027-1" }));
  });

  it("tells no twin from no answer", async () => {
    // Neither knows a number: no twin, and aita is not asked.
    expect(await findYanhe2Twin({ id: "101" }, "tok", "jwt")).toEqual({ kind: "missing" });
    expect(mocks.findYanhe2CourseByCode).not.toHaveBeenCalled();

    mocks.searchIndex.mockRejectedValue(new IndexError("network", "offline"));
    mocks.getCourseList.mockRejectedValue(new Error("offline"));
    expect(await findYanhe2Twin({ id: "101" }, "tok", "jwt")).toEqual({ kind: "unknown" });

    const row = { id: "101", title: "泛函分析", number: "N-101", school_year: "2026-2027", semester: "1" };
    mocks.findYanhe2CourseByCode.mockResolvedValue({ kind: "ok", data: null });
    expect(await findYanhe2Twin(row, "tok", "jwt")).toEqual({ kind: "missing" });
    mocks.findYanhe2CourseByCode.mockResolvedValue({ kind: "rejected" });
    expect(await findYanhe2Twin(row, "tok", "jwt")).toEqual({ kind: "unknown" });
  });

  it("never asks Yanhekt's list for an earlier term's course", async () => {
    mocks.isEarlierTermCourse.mockResolvedValue(true);
    expect(await findYanhe2Twin({ id: "101", school_year: "2025-2026", semester: "2" }, "tok", "jwt")).toEqual({ kind: "missing" });
    expect(mocks.isEarlierTermCourse).toHaveBeenCalledWith("101", "tok", "2025-2026-2");
    expect(mocks.getCourseList).not.toHaveBeenCalled();

    // No Index answer either: ask again later.
    mocks.searchIndex.mockRejectedValue(new IndexError("network", "offline"));
    expect(await findYanhe2Twin({ id: "101", school_year: "2025-2026", semester: "2" }, "tok", "jwt")).toEqual({ kind: "unknown" });
    expect(mocks.getCourseList).not.toHaveBeenCalled();
  });
});
