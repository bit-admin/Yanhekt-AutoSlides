/**
 * The demo's Yanhe 2.0: a session, the answers behind `/api/yanhe2/*`, slide
 * images and transcripts. Every course of `demoData` has a twin here, with the
 * same lectures at the same seconds, which is how the app matches the two.
 * Fabricated like the rest; English by the same house convention.
 */

import { writeCaptionRecord } from "../lib/captionStore";
import { yanhektStartSeconds } from "../lib/yanhe2Slides";
import type { Yanhe2TranscriptLine } from "../lib/yanhe2Transcript";
import type { Yanhe2Session } from "../../../shared/yanhe2Session";
import {
  courseNumber,
  courseTerm,
  DEMO_BADGE,
  DEMO_COURSES,
  DEMO_NICKNAME,
  DEMO_PAST_COURSES,
  demoDeck,
  demoSessionRows,
  demoYanhe2Id,
  findCourse,
  type DemoCourse,
} from "./demoData";
import { toPngBlob } from "./seedSlides";

const DEMO_USER_ID = 10001;
const TENANT = 21;
/** Six current courses (Yanhekt's enrolled list) and the earlier-term ones. */
const MY_COURSES = [...DEMO_COURSES.slice(0, 6), ...DEMO_PAST_COURSES];
/** Bookmarks match Yanhekt's subscriptions, so the sync has nothing to send. */
const BOOKMARKED = ["501", "410", "402"];

const aitaId = demoYanhe2Id;
const yanhektId = (id: string) => id.slice(1);

const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A session of the demo account: a JWT-shaped string no server would accept. */
export function demoSignIn(): Yanhe2Session {
  const expiresAt = Date.now() + 30 * 86400000;
  return {
    account: DEMO_BADGE,
    name: DEMO_NICKNAME,
    expiresAt,
    jwt: [{ alg: "none" }, { account: DEMO_BADGE, exp: Math.floor(expiresAt / 1000) }, { demo: true }]
      .map(base64Url)
      .join("."),
    userId: DEMO_USER_ID,
    tenantId: TENANT,
    playSigningPhone: "",
  };
}

// ---------------------------------------------------------------- answers ---

const information = (c: DemoCourse) => {
  const [first, second] = courseTerm(c).split("-");
  return JSON.stringify({ kkxn: `${first}-${second}`, kkxq: String(c.semester), kcwybm: courseNumber(c) });
};

const courseRow = (c: DemoCourse) => ({
  id: aitaId(c.id),
  title: c.title,
  kcwybm: courseNumber(c),
  term_name: courseTerm(c),
  information: information(c),
});

const TERMS = [
  ["2025-2026", "2", false],
  ["2025-2026", "1", true],
  ["2024-2025", "2", false],
  ["2024-2025", "1", false],
].map(([year, season, current], index) => ({ id: 43 - index, term_name: `${year}-${season}`, season, year, current }));

function slideRows(courseId: string) {
  // At the player's parked position (34:12) the second slide, the one on the
  // poster, is the current one.
  const times = [1, 1500, 2700, 4000];
  return demoDeck(courseId)
    .filter((slide) => !slide.trash)
    .map((_, index) => ({
      content: JSON.stringify({
        pptimgurl: `https://aita.yanhekt.cn/ai-nginx/demo/${courseId}/${index}.jpg`,
        created: times[index],
      }),
    }));
}

const SENTENCES = [
  "Let us pick up where we stopped last week.",
  "Keep the definition in front of you while we work through this.",
  "The hypothesis matters here, so do not drop it.",
  "Take a bounded sequence and look at its image.",
  "We can pass to a convergent subsequence.",
  "This is the step people usually skip in the exam.",
  "Now the spectrum: away from zero, every point is an eigenvalue.",
  "And each of those eigenspaces is finite dimensional.",
  "So zero is the only place the eigenvalues can accumulate.",
  "Try the diagonal operator yourself before next time.",
  "Are there any questions so far?",
];

function transcriptLines(): Yanhe2TranscriptLine[] {
  const lines: Yanhe2TranscriptLine[] = [];
  for (let begin = 2, i = 0; begin < 5400; begin += 24, i++) {
    lines.push({ begin, end: begin + 20, text: SENTENCES[i % SENTENCES.length] });
  }
  return lines;
}

/** `/api/yanhe2/*`, by aita path. Anything else is a 404, like the Worker's table. */
export function demoYanhe2(path: string, params: URLSearchParams): Response {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const courseId = yanhektId(params.get("course_id") ?? "");

  switch (path) {
    case "/userapi/v1/infosimple":
      return json({ code: 200, params: { id: DEMO_USER_ID, tenant_id: TENANT, phone: "", realname: DEMO_NICKNAME } });
    case "/vlabpassportapi/v1/account-profile/course": {
      const data = MY_COURSES.map((c) => ({
        Id: Number(aitaId(c.id)),
        Title: c.title,
        TermName: courseTerm(c),
        information: information(c),
      }));
      return json({ code: 1000, params: { result: { data, total: data.length } } });
    }
    case "/courseapi/v3/multi-search/get-course-detail": {
      const course = findCourse(courseId);
      if (!course) return json({ code: 404 });
      const sessions = demoSessionRows(course.id).map((row) => ({
        id: aitaId(row.id),
        class_begin: yanhektStartSeconds(row.started_at),
      }));
      return json({ code: 0, data: { ...courseRow(course), sub_list: sessions } });
    }
    case "/courseapi/v2/schedule/search-term":
      return json({ code: 0, list: TERMS });
    case "/courseapi/v3/multi-search/get-course-list": {
      const keyword = (params.get("title") ?? "").trim().toLowerCase();
      const term = TERMS.find((t) => String(t.id) === params.get("term"))?.term_name;
      const list = [...DEMO_COURSES, ...DEMO_PAST_COURSES]
        .filter((c) => !term || courseTerm(c) === term)
        .filter((c) => c.title.toLowerCase().includes(keyword) || c.professor.toLowerCase().includes(keyword))
        .map(courseRow);
      return json({ code: 0, data: { total: String(list.length), list } });
    }
    case "/pptnote/v1/schedule/search-ppt":
      return json({ code: 0, list: findCourse(courseId) ? slideRows(courseId) : [] });
    case "/courseapi/v3/web-socket/search-trans-result": {
      const all_content = transcriptLines().map((l) => ({ Text: l.text, BeginSec: l.begin, EndSec: l.end }));
      return json({ code: 0, list: [{ all_content }] });
    }
    case "/courseapi/v3/course-collect/lists": {
      const models = BOOKMARKED.map((id) => ({ course_id: aitaId(id), course_title: findCourse(id)?.title }));
      return json({ result: { err: 200, data: { models, total: models.length } } });
    }
    case "/courseapi/v3/course-collect/down":
      return json({ result: { err: 200, data: {} } });
    default:
      return json({ error: "offline in demo" }, 404);
  }
}

// ----------------------------------------------------------------- images ---

const images = new Map<string, Promise<string>>();

/**
 * The picture behind a demo slide address, as a PNG data URI: PNG, not the
 * deck's SVG, because saving and copying decode it with `createImageBitmap`.
 */
export function demoSlideImage(url: string): Promise<string> {
  let image = images.get(url);
  if (!image) {
    const [, courseId = "", index = "0"] = /\/demo\/(\d+)\/(\d+)\.jpg$/.exec(url) ?? [];
    const source = demoDeck(courseId).filter((slide) => !slide.trash)[Number(index)]?.dataUrl ?? "";
    image = toPngBlob(source).then(
      (blob) =>
        new Promise<string>((resolve) => {
          if (!blob) return resolve(source);
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => resolve(source);
          reader.readAsDataURL(blob);
        }),
    );
    images.set(url, image);
  }
  return image;
}

// ------------------------------------------------------------ transcripts ---

/**
 * Store every lecture's transcript with its delay already measured: there is no
 * audio here to measure against.
 */
export async function seedTranscripts(): Promise<void> {
  const lines = transcriptLines();
  await Promise.all(
    [...DEMO_COURSES, ...DEMO_PAST_COURSES].flatMap((c) =>
      demoSessionRows(c.id).map((row) => writeCaptionRecord({ subId: aitaId(row.id), lines, measured: 3 })),
    ),
  );
}
