import { describe, expect, it } from "vitest";
import { generateBookmarklet } from "./bookmarklet";
import { parseBookmarkletReturn } from "./bookmarkletReturn";

const RETURN = "https://web.example/login";
const TOKEN = "a".repeat(32);

function jwt(exp: number): string {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${part({ alg: "HS256" })}.${part({ account: "1120000000", exp })}.c2lnbmF0dXJl`;
}

interface Page {
  host: string;
  auth?: string | null;
  cookie?: string;
  confirmAnswer?: boolean;
}

/** Runs the bookmark as a browser would, against a fake page. */
function click(page: Page) {
  const opened: string[] = [];
  const alerts: string[] = [];
  const confirms: string[] = [];
  const prompts: Array<[string, string]> = [];
  const href = generateBookmarklet("en", RETURN);
  expect(href.startsWith("javascript:")).toBe(true);
  const source = decodeURIComponent(href.slice("javascript:".length));
  const run = new Function("window", "location", "localStorage", "document", "alert", "confirm", "prompt", source);
  run(
    { open: (url: string) => opened.push(url) },
    { hostname: page.host },
    { getItem: (key: string) => (key === "auth" ? page.auth ?? null : null) },
    { cookie: page.cookie ?? "" },
    (text: string) => alerts.push(text),
    (text: string) => {
      confirms.push(text);
      return page.confirmAnswer ?? false;
    },
    (label: string, value: string) => {
      prompts.push([label, value]);
      return null;
    },
  );
  return { opened, alerts, confirms, prompts };
}

function returned(url: string) {
  expect(url.startsWith(`${RETURN}?`)).toBe(true);
  return parseBookmarkletReturn(new URL(url).searchParams);
}

describe("sign-in bookmarklet", () => {
  const auth = JSON.stringify({ token: TOKEN });
  const live = jwt(Math.floor(Date.now() / 1000) + 3600);

  it("brings both sign-ins back from www, unwrapping the Yii cookie", () => {
    const wrapped = encodeURIComponent(`5f3c…a:2:{i:0;s:6:"_token";i:1;s:${live.length}:"${live}";}`);
    const { opened } = click({ host: "www.yanhekt.cn", auth, cookie: `JWTUser=x; _token=${wrapped}; other=1`, confirmAnswer: true });
    expect(opened).toHaveLength(1);
    expect(returned(opened[0])).toEqual({ token: TOKEN, yanhe2: live, yanhe2State: "found", legacy: false });
  });

  it("continues with Yanhekt only when aita's cookie is absent or expired", () => {
    const none = click({ host: "www.yanhekt.cn", auth, confirmAnswer: true });
    expect(returned(none.opened[0])).toMatchObject({ token: TOKEN, yanhe2: "", yanhe2State: "missing" });

    const old = jwt(Math.floor(Date.now() / 1000) - 60);
    const expired = click({ host: "www.yanhekt.cn", auth, cookie: `_token=${encodeURIComponent(old)}`, confirmAnswer: true });
    expect(returned(expired.opened[0])).toMatchObject({ token: TOKEN, yanhe2: "", yanhe2State: "expired" });
    expect(expired.opened[0]).not.toContain(old);
  });

  it("shows the values to copy by hand when the user declines to return", () => {
    const both = click({ host: "www.yanhekt.cn", auth, cookie: `_token=${encodeURIComponent(live)}`, confirmAnswer: false });
    expect(both.opened).toEqual([]);
    expect(both.confirms[0]).toContain("Yanhe 2.0 sign-ins");
    expect(both.prompts.map(([, value]) => value)).toEqual([TOKEN, live]);

    const only = click({ host: "www.yanhekt.cn", auth, confirmAnswer: false });
    expect(only.confirms[0]).toContain("aita.yanhekt.cn first");
    expect(only.prompts.map(([, value]) => value)).toEqual([TOKEN]);
  });

  it("stops without a Yanhekt sign-in", () => {
    const { opened, alerts } = click({ host: "www.yanhekt.cn", auth: null, cookie: `_token=${live}` });
    expect(opened).toEqual([]);
    expect(alerts).toHaveLength(1);
  });

  it("sends a click on aita to www instead of reading anything", () => {
    const { opened, confirms } = click({ host: "aita.yanhekt.cn", auth, cookie: `_token=${live}`, confirmAnswer: true });
    expect(confirms).toHaveLength(1);
    expect(opened).toEqual(["https://www.yanhekt.cn/"]);
  });

  it("offers www off-site and does nothing when declined", () => {
    expect(click({ host: "example.com", confirmAnswer: false }).opened).toEqual([]);
    expect(click({ host: "notyanhekt.cn", confirmAnswer: true }).opened).toEqual(["https://www.yanhekt.cn/"]);
  });
});
