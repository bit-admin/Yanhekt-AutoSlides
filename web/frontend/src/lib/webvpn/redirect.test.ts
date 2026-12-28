import page from "../../../index.html?raw";
import { describe, expect, it } from "vitest";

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
    expect(moveFrom(`${SITE}/recorded?from=x`, true)).toBe(`${SITE}/webvpn/?from=x#/recorded`);
    expect(moveFrom(`${SITE}/webvpn/#/recorded`, false)).toBe(`${SITE}/recorded`);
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
