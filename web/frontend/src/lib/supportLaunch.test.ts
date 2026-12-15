import { describe, expect, it } from "vitest";
import { isSupportPath, parseSupportLaunch } from "./supportLaunch";

const TOKEN = "0123456789abcdef0123456789abcdef";

describe("parseSupportLaunch", () => {
  it("reads the desktop link", () => {
    const params = new URLSearchParams(
      `token=${TOKEN}&app=desktop&version=5.3.1&os=darwin&arch=arm64&electron=45.4.1`,
    );
    expect(parseSupportLaunch(params)).toEqual({
      token: TOKEN,
      product: "desktop",
      client: { version: "5.3.1", os: "darwin", arch: "arm64", electron: "45.4.1" },
    });
  });

  it("drops a token that is not one, and details that do not look right", () => {
    const params = new URLSearchParams("token=nope&app=desktop&version=latest&os=beos&arch=x64");
    expect(parseSupportLaunch(params)).toEqual({ token: null, product: "desktop", client: { arch: "x64" } });
  });

  it("keeps no app details for the web or an unknown app", () => {
    expect(parseSupportLaunch(new URLSearchParams("app=web&version=5.3.1"))).toEqual({ token: null, product: "web", client: {} });
    expect(parseSupportLaunch(new URLSearchParams("app=phone"))).toEqual({ token: null, product: null, client: {} });
  });
});

describe("isSupportPath", () => {
  it("matches the support page only", () => {
    expect(isSupportPath("/support")).toBe(true);
    expect(isSupportPath("/support/")).toBe(true);
    expect(isSupportPath("/")).toBe(false);
    expect(isSupportPath("/supporter")).toBe(false);
  });
});
