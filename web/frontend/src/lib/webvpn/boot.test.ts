import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import page from "../../../index.html?raw";
import { boot, untouched } from "./boot";

const APP = "(function(){})();";
const PAGE = "<!doctype html><html></html>";

/** Runs the page's script against these answers in turn; what it asked for and what it ran. */
async function start(answers: (string | number)[]) {
  const asked: { url: string; cache?: string }[] = [];
  const ran: string[] = [];
  const fetchFake = (url: string, init: RequestInit) => {
    asked.push({ url, cache: init.cache });
    const answer = answers[asked.length - 1];
    if (typeof answer === "number") return Promise.resolve(new Response("", { status: answer }));
    return Promise.resolve(new Response(answer));
  };
  // The last failure is thrown on purpose, for the console.
  const script = boot("assets/app.txt").replace("load().then(", "return load().then(").replace("(function () {", "return (function () {");
  const failed = (new Function("window", "fetch", script)({ vpn_eval: () => undefined, eval: (code: string) => ran.push(code) }, fetchFake) as Promise<void>)
    .then(() => false, () => true);
  await vi.runAllTimersAsync();
  return { asked, ran, failed: await failed };
}

describe("the edition's theme script", () => {
  it("reads the settings the app saves, not WebVPN's copy", () => {
    const theme = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((found) => found[1]).find((code) => code.includes("autoslides.config"))!;
    const script = untouched(theme);
    expect(script.startsWith('(0, window["ev" + "al"])(')).toBe(true);
    const ran: string[] = [];
    new Function("window", script)({ eval: (code: string) => ran.push(code) });
    expect(ran).toEqual([theme]);
  });
});

describe("the edition's start", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("runs the app from one request", async () => {
    expect(await start([APP])).toEqual({ asked: [{ url: "assets/app.txt", cache: "default" }], ran: [APP], failed: false });
  });

  it("takes eval off window before calling it, or WebVPN rewrites the app", () => {
    // A method call, `window["ev" + "al"](code)`, goes through WebVPN's vpn_call_fn.
    expect(boot("assets/app.txt")).toContain('(0, window["ev" + "al"])(code)');
  });

  it("never runs a page sent instead of the app, and asks past the caches", async () => {
    const { asked, ran } = await start([PAGE, PAGE, APP]);
    expect(ran).toEqual([APP]);
    expect(asked[1]).toEqual({ url: "assets/app.txt", cache: "reload" });
    expect(asked[2].url).toMatch(/^assets\/app\.txt\?again=\d+$/);
  });

  it("gives up after four tries", async () => {
    const { asked, ran, failed } = await start([PAGE, 503, PAGE, PAGE, APP]);
    expect([asked.length, ran, failed]).toEqual([4, [], true]);
  });
});
