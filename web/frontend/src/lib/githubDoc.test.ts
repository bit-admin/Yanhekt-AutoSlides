import { describe, expect, it } from "vitest";
import { devLinkResolver, devPageIdFor, isDevPageId, resolveRepoPath } from "./githubDoc";

describe("Developer Docs paths", () => {
  it("resolves links against the file's own folder", () => {
    expect(resolveRepoPath("requests.md#6-watch-progress", "docs/yanhekt/api.md")).toEqual({
      path: "docs/yanhekt/requests.md",
      hash: "#6-watch-progress",
    });
    expect(resolveRepoPath("../web/src/app.ts", "docs/web.md")?.path).toBe("web/src/app.ts");
  });

  it("maps only Markdown under docs/ to pages, never the index", () => {
    expect(devPageIdFor("docs/yanhekt/api.md")).toBe("yanhekt/api");
    expect(devPageIdFor("docs/README.md")).toBeNull();
    expect(devPageIdFor("indexer/README.md")).toBeNull();
    expect(devPageIdFor("docs/report.pdf")).toBeNull();
  });

  it("accepts plain page ids only", () => {
    expect(isDevPageId("overview")).toBe(true);
    expect(isDevPageId("yanhe2/api")).toBe(true);
    for (const bad of ["", "../secrets", "a//b", "a/./b", "a b", "a?x"]) expect(isDevPageId(bad)).toBe(false);
  });

  it("keeps docs links in-app and sends the rest to GitHub", () => {
    const resolve = devLinkResolver("docs/web.md")!;
    expect(resolve("yanhekt/requests.md#6-watch-progress", "href")).toBe("/docs/dev/yanhekt/requests#6-watch-progress");
    expect(resolve("README.md", "href")).toBe("/docs");
    expect(resolve("../web/src/app.ts", "href")).toBe(
      "https://github.com/bit-admin/Yanhekt-AutoSlides/blob/main/web/src/app.ts",
    );
    expect(resolve("images/icon.png", "src")).toBe(
      "https://raw.githubusercontent.com/bit-admin/Yanhekt-AutoSlides/main/docs/images/icon.png",
    );
  });
});
