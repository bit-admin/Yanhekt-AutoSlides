import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_COURSE_COVER, resolveCourseCover } from "./courseCover";

const COVER = "https://covers.example/a.png";

describe("resolveCourseCover", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes the course's own cover, and ours without one", () => {
    expect(resolveCourseCover(` ${COVER} `)).toBe(COVER);
    expect(resolveCourseCover("  ")).toBe(DEFAULT_COURSE_COVER);
    expect(resolveCourseCover(null)).toBe(DEFAULT_COURSE_COVER);
  });

  it("always takes ours in the WebVPN edition", () => {
    vi.stubGlobal("__WEBVPN__", true);
    expect(resolveCourseCover(COVER)).toBe(DEFAULT_COURSE_COVER);
  });
});
