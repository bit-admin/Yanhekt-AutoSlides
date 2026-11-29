import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { YANHE2_ENDPOINTS, yanhe2EndpointFor } from "./yanhe2Endpoints";

describe("the Yanhe 2.0 endpoint table", () => {
  it("matches paths exactly", () => {
    expect(yanhe2EndpointFor("GET", "/userapi/v1/infosimple")?.effect).toBe("read");
    expect(yanhe2EndpointFor("GET", "/userapi/v1/infosimple/x")).toBeNull();
    expect(yanhe2EndpointFor("GET", "/userapi/v1")).toBeNull();
    expect(yanhe2EndpointFor("POST", "/userapi/v1/infosimple")).toBeNull();
  });

  it("has one row per method and path", () => {
    const keys = YANHE2_ENDPOINTS.map((e) => `${e.method} ${e.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("covers every Yanhe 2.0 path the frontend names", () => {
    const text = readFileSync(new URL("../../frontend/src/lib/yanhe2Api.ts", import.meta.url), "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\*|\/\/)/.test(line))
      .join("\n");
    const named = [...text.matchAll(/["'`](\/(?:[a-z]+api|pptnote)\/v\d+\/[\w/-]+)/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(0);
    for (const path of named) expect(yanhe2EndpointFor("GET", path), path).not.toBeNull();
  });
});
