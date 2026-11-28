import { describe, expect, it } from "vitest";
import { chapterSeekTarget, chaptersOf, gallerySlidesOf } from "./slideChapters";

const slides = [
  { seconds: 0, url: "https://aita.yanhekt.cn/ai-nginx/x/0.jpg" },
  { seconds: 75, url: "https://aita.yanhekt.cn/ai-nginx/x/75000.jpg" },
  { seconds: 3725, url: "https://aita.yanhekt.cn/ai-nginx/x/3725000.jpg" },
];

describe("server slides as chapters and gallery rows", () => {
  it("runs each chapter until the next slide appears", () => {
    const chapters = chaptersOf(slides);
    expect(chapters.map((c) => [c.index, c.startTime, c.endTime])).toEqual([
      [0, 0, 75],
      [1, 75, 3725],
      [2, 3725, Number.POSITIVE_INFINITY],
    ]);
    expect(chapters[1].imageUrl).toBe(slides[1].url);
    expect(chapterSeekTarget(chapters[0])).toBe(0);
    expect(chapterSeekTarget(chapters[1])).toBeCloseTo(75.05);
  });

  it("names gallery rows in order with the time each appeared", () => {
    expect(gallerySlidesOf(slides).map((s) => [s.title, s.timestamp, s.dataUrl])).toEqual([
      ["Slide_001.jpg", "0:00", slides[0].url],
      ["Slide_002.jpg", "1:15", slides[1].url],
      ["Slide_003.jpg", "1:02:05", slides[2].url],
    ]);
  });
});
