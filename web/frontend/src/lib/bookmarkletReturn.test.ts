import { describe, expect, it } from "vitest";
import { checkYanhe2Paste, extractYanhe2Jwt, parseBookmarkletReturn } from "./bookmarkletReturn";

const TOKEN = "a".repeat(32);
const NOW = 1_800_000_000_000;

function jwt(exp: number): string {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${part({ alg: "HS256" })}.${part({ account: "1120000000", exp })}.c2ln`;
}

const parse = (query: string) => parseBookmarkletReturn(new URLSearchParams(query));

describe("parseBookmarkletReturn", () => {
  it("reads a bare ?token= as legacy (old bookmark or old desktop)", () => {
    expect(parse(`token=${TOKEN}`)).toEqual({ token: TOKEN, yanhe2: "", yanhe2State: null, legacy: true });
  });

  it("reads version 2 from the bookmarklet", () => {
    const value = jwt(NOW / 1000 + 60);
    expect(parse(`v=2&token=${TOKEN}&jwt=${encodeURIComponent(value)}`)).toEqual({
      token: TOKEN, yanhe2: value, yanhe2State: "found", legacy: false,
    });
    expect(parse(`v=2&token=${TOKEN}&yanhe2_error=missing`)?.yanhe2State).toBe("missing");
    expect(parse(`v=2&token=${TOKEN}&yanhe2_error=expired`)?.yanhe2State).toBe("expired");
  });

  it("says nothing about Yanhe 2.0 for the desktop's version 2 link", () => {
    expect(parse(`v=2&token=${TOKEN}`)).toEqual({ token: TOKEN, yanhe2: "", yanhe2State: null, legacy: false });
    expect(parse(`v=2&token=${TOKEN}&yanhe2_error=bogus`)?.yanhe2State).toBeNull();
  });

  it("needs a token", () => {
    expect(parse("v=2&yanhe2_error=missing")).toBeNull();
    expect(parse("token=%20")).toBeNull();
  });
});

describe("Yanhe 2.0 paste", () => {
  const live = jwt(NOW / 1000 + 60);

  it("finds the JWT in a bare paste or the URL-encoded cookie", () => {
    expect(extractYanhe2Jwt(live)).toBe(live);
    expect(extractYanhe2Jwt(encodeURIComponent(`abc:2:{i:1;s:9:"${live}";}`))).toBe(live);
    expect(extractYanhe2Jwt("%E0%A4%A")).toBe("");
  });

  it("checks shape and expiry only", () => {
    expect(checkYanhe2Paste("  ", NOW)).toBe("empty");
    expect(checkYanhe2Paste(live, NOW)).toBe("ok");
    expect(checkYanhe2Paste(jwt(NOW / 1000 - 1), NOW)).toBe("expired");
    expect(checkYanhe2Paste("not a session", NOW)).toBe("unreadable");
    expect(checkYanhe2Paste("eyJhbGciOiJIUzI1NiJ9.bm90IGpzb24.c2ln", NOW)).toBe("unreadable");
  });
});
