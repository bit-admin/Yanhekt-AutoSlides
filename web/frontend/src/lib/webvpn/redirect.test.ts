import page from "../../../index.html?raw";
import redirects from "../../../public/_redirects?raw";
import { describe, expect, it } from "vitest";
import { webvpnAddress } from "./address";

/** Runs index.html's own script for one address; the address it moves to, or null. */
function moveFrom(href: string, inside: boolean): string | null {
  const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((found) => found[1]).find((code) => code.includes("vpn_eval"));
  let moved: string | null = null;
  const { pathname, search, hash } = new URL(href);
  const location = { pathname, search, hash, replace: (to: string) => { moved = new URL(to, href).href; } };
  new Function("window", "location", script!)(inside ? { vpn_eval: () => undefined } : {}, location);
  return moved;
}

const SITE = "https://www.yanhekt.org";

describe("the move between the site and its WebVPN edition", () => {
  it("keeps the page being opened", () => {
    expect(moveFrom(`${SITE}/recorded?from=x`, true)).toBe(`${SITE}/webvpn/#/recorded?from=x`);
    expect(moveFrom(`${SITE}/search?q=a%20b&mode=index`, true)).toBe(`${SITE}/webvpn/#/search?q=a%20b&mode=index`);
    expect(moveFrom(`${SITE}/webvpn/#/search?q=a%20b`, false)).toBe(`${SITE}/search?q=a%20b`);
    expect(moveFrom(`${SITE}/webvpn/#/recorded`, false)).toBe(`${SITE}/recorded`);
  });

  it("leaves a sign-in link's query in the address, where the app reads it", () => {
    expect(moveFrom(`${SITE}/?v=2&token=abc&jwt=def`, true)).toBe(`${SITE}/webvpn/?v=2&token=abc&jwt=def#/`);
    expect(moveFrom(`${SITE}/webvpn/?token=abc#/`, false)).toBe(`${SITE}/?token=abc`);
  });

  it("stays where it belongs", () => {
    expect(moveFrom(`${SITE}/recorded`, false)).toBeNull();
    expect(moveFrom(`${SITE}/webvpn/#/recorded`, true)).toBeNull();
    expect(moveFrom(`${SITE}/demo/`, true)).toBeNull();
  });

  it("never leaves the site", () => {
    for (const hash of ["#//evil.example", "#/\\evil.example", "#https://evil.example"]) {
      expect(moveFrom(`${SITE}/webvpn/${hash}`, false)).toBe(`${SITE}/`);
    }
  });
});

describe("the short link /vpn", () => {
  it("opens the edition inside WebVPN", async () => {
    const rules = redirects.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(" "));
    const edition = await webvpnAddress(`${SITE}/webvpn/`);
    expect(rules).toEqual([["/vpn", edition, "302"], ["/vpn/", edition, "302"]]);
  });
});
