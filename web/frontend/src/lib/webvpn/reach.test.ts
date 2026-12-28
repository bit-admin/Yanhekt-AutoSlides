import { afterEach, describe, expect, it, vi } from "vitest";
import { webvpnAddress } from "./address";
import { canReachWebvpn, editionAddress } from "./reach";

const SITE = "https://www.yanhekt.org";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("whether WebVPN can be opened", () => {
  it("takes any answer, and sends no cookie or referrer", async () => {
    // What a no-cors request gets: nothing readable, status 0.
    const fetch = vi.fn(async () => Response.error());
    vi.stubGlobal("fetch", fetch);
    expect(await canReachWebvpn()).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      "https://webvpn.bit.edu.cn/favicon.ico",
      expect.objectContaining({ mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer" }),
    );
  });

  it("says no when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await canReachWebvpn()).toBe(false);
  });

  it("says no when nothing answers in time", async () => {
    const abort = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(abort.signal);
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    const answer = canReachWebvpn();
    abort.abort(new DOMException("", "TimeoutError"));
    expect(await answer).toBe(false);
  });
});

describe("where /vpn goes", () => {
  it("opens the edition, at the page its hash names", async () => {
    const edition = await webvpnAddress(`${SITE}/webvpn/`);
    expect(await editionAddress(SITE, "")).toBe(edition);
    expect(await editionAddress(SITE, "#/recorded?from=x")).toBe(`${edition}#/recorded?from=x`);
    expect(await editionAddress(SITE, "#other")).toBe(edition);
  });
});
