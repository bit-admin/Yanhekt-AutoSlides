import { describe, expect, it } from "vitest";
import { parseCourseSessions } from "./yanhe2Courses";
import { isYanhe2SlideImageUrl, parseYanhe2Slides, pickYanhe2Session, yanhektStartSeconds } from "./yanhe2Slides";

// Port of the desktop app's yanhe2Slides / yanhe2Twin tests; fabricated ids.
const DIR = "https://aita.yanhekt.cn/ai-nginx/ai3/ppt/20260921/00000000-0000-4000-8000-000000000000";

const row = (file: string, created: number) => ({
  sub_id: "3000101",
  course_id: "200101",
  created_sec: created,
  content: JSON.stringify({ detecttype: "ppt", pptimgurl: `${DIR}/${file}`, created }),
});

describe("parseYanhe2Slides", () => {
  it("reads the image and the time out of each row, in time order", () => {
    expect(parseYanhe2Slides({ code: 0, total: 2, list: [row("680900.jpg", 681), row("0.jpg", 0)] })).toEqual([
      { seconds: 0, url: `${DIR}/0.jpg` },
      { seconds: 681, url: `${DIR}/680900.jpg` },
    ]);
  });

  it("treats a lecture without slides as an empty list, and refuses another envelope", () => {
    expect(parseYanhe2Slides({ code: 0, total: 0, list: [] })).toEqual([]);
    expect(parseYanhe2Slides({ code: 0, total: 0 })).toEqual([]);
    expect(parseYanhe2Slides({ code: -1, msg: "没有数据" })).toBeNull();
  });

  it("drops rows it cannot use", () => {
    const slides = parseYanhe2Slides({
      code: 0,
      list: [
        { content: "not json" },
        { content: JSON.stringify({ pptimgurl: "https://example.com/ai-nginx/a.jpg", created: 5 }) },
        null,
        row("ok.jpg", 12),
      ],
    });
    expect(slides).toEqual([{ seconds: 12, url: `${DIR}/ok.jpg` }]);
  });
});

describe("isYanhe2SlideImageUrl", () => {
  it("takes images in aita's /ai-nginx/ tree only", () => {
    expect(isYanhe2SlideImageUrl(`${DIR}/0.jpg`)).toBe(true);
    expect(isYanhe2SlideImageUrl(`${DIR}/0.PNG`)).toBe(true);
    expect(isYanhe2SlideImageUrl(`${DIR}/0.gif`)).toBe(false);
    expect(isYanhe2SlideImageUrl("https://aita.yanhekt.cn/play/0.jpg")).toBe(false);
    expect(isYanhe2SlideImageUrl("http://aita.yanhekt.cn/ai-nginx/0.jpg")).toBe(false);
    expect(isYanhe2SlideImageUrl("not a url")).toBe(false);
  });
});

describe("the Yanhe 2.0 session of a Yanhekt lecture", () => {
  it("reads Yanhekt's wall clock as Beijing time", () => {
    expect(yanhektStartSeconds("2026-09-21 08:00:00")).toBe(1789948800);
    expect(yanhektStartSeconds("2026-09-21 00:30:00")).toBe(1789948800 - 7.5 * 3600);
    expect(yanhektStartSeconds("1789948800")).toBeNull();
  });

  it("takes the one session starting at that second", () => {
    const sessions = [{ subId: "1", startAt: 1789948800 }, { subId: "2", startAt: 1789974900 }];
    expect(pickYanhe2Session(sessions, "2026-09-21 15:15:00")?.subId).toBe("2");
    expect(pickYanhe2Session([...sessions, { subId: "3", startAt: 1789974900 }], "2026-09-21 15:15:00")).toBeNull();
    expect(pickYanhe2Session(sessions, "2026-09-22 08:00:00")).toBeNull();
    expect(pickYanhe2Session(sessions, "")).toBeNull();
  });

  it("walks the course detail's nested session list", () => {
    const body = {
      code: 0,
      data: {
        id: 200101,
        sub_list: { 2026: { 9: { 4: [{ id: "3000102", class_begin: "1789974900" }, { id: "3000101", class_begin: 1789948800 }] } } },
      },
    };
    expect(parseCourseSessions(body)).toEqual([
      { subId: "3000101", startAt: 1789948800 },
      { subId: "3000102", startAt: 1789974900 },
    ]);
    expect(parseCourseSessions({ code: 0, data: { id: 1, sub_list: [] } })).toEqual([]);
    expect(parseCourseSessions({ code: 1 })).toBeNull();
  });
});
