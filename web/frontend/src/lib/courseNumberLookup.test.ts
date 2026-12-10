import { describe, expect, it, vi } from "vitest";
import { createCourseNumberLookup } from "./courseNumberLookup";

const token = "t".repeat(32);

function lookup(options: { rows?: unknown[]; fail?: boolean; indexed?: unknown[]; earlier?: boolean } = {}) {
  const listCourses = vi.fn(async () => {
    if (options.fail) throw new Error("no answer");
    return { data: (options.rows ?? [{ id: 80102, number: "K-0002" }, { id: 80101, number: "K-0001" }]) as never };
  });
  const searchById = vi.fn(async () => ({ results: (options.indexed ?? []) as never }));
  const isEarlier = vi.fn(async (_id: string, _token: string, term?: string | null) => options.earlier ?? term === "2025-2026-1");
  return { numberOf: createCourseNumberLookup(listCourses, searchById, isEarlier), listCourses, searchById };
}

describe("courseNumberLookup", () => {
  it("answers the row whose id is the course's, and asks once per course", async () => {
    const { numberOf, listCourses, searchById } = lookup();
    expect(await numberOf("80101", token)).toBe("K-0001");
    expect(await numberOf("80101", token)).toBe("K-0001");
    expect(listCourses).toHaveBeenCalledTimes(1);
    expect(searchById).not.toHaveBeenCalled();
  });

  it("reads an earlier term's course from the Index, never the list", async () => {
    const { numberOf, listCourses, searchById } = lookup({ indexed: [{ id: 70001, number: "K-7001" }] });
    expect(await numberOf("70001", token, "2025-2026-1")).toBe("K-7001");
    expect(listCourses).not.toHaveBeenCalled();
    expect(searchById).toHaveBeenCalledWith("70001");
  });

  it("asks the Index when the list does not give the course", async () => {
    const { numberOf, searchById } = lookup({ rows: [], indexed: [{ id: 70002, number: "K-7002" }] });
    expect(await numberOf("70002", token)).toBe("K-7002");
    expect(searchById).toHaveBeenCalledTimes(1);
  });

  it("answers null with no sign-in, a bad id, no such course or no answer, and does not keep a failure", async () => {
    expect(await lookup().numberOf("80101", null)).toBeNull();
    expect(await lookup().numberOf("live_1", token)).toBeNull();
    expect(await lookup({ rows: [] }).numberOf("80101", token)).toBeNull();
    const failing = lookup({ fail: true });
    expect(await failing.numberOf("80101", token)).toBeNull();
    expect(await failing.numberOf("80101", token)).toBeNull();
    expect(failing.listCourses).toHaveBeenCalledTimes(2);
  });
});
