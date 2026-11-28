import { describe, expect, it } from "vitest";
import { saveServerSlides, type ServerSlideSaveDeps } from "./serverSlideSave";

function deps(existing: number, opts: { replace?: boolean; failUrl?: string; exists?: boolean } = {}) {
  const calls: string[] = [];
  const d: ServerSlideSaveDeps = {
    fetchAsPng: async (url) => {
      calls.push(`fetch:${url}`);
      return url === opts.failUrl ? null : new Blob([url]);
    },
    countActive: async () => existing,
    folderExists: async () => opts.exists ?? existing > 0,
    confirmReplace: async (count) => {
      calls.push(`ask:${count}`);
      return opts.replace ?? true;
    },
    removeFolder: async (folder) => void calls.push(`remove:${folder}`),
    recordMetadata: async (folder) => void calls.push(`meta:${folder}`),
    saveBlob: async (_folder, filename) => {
      calls.push(`save:${filename}`);
      return true;
    },
    now: () => 1000,
  };
  return { d, calls };
}

describe("saveServerSlides", () => {
  it("writes an empty folder without asking, in slide order", async () => {
    const { d, calls } = deps(0);
    expect(await saveServerSlides("F", ["a", "b"], d)).toBe("saved");
    expect(calls.filter((c) => !c.startsWith("fetch"))).toEqual(["meta:F", "save:Slide_1000.png", "save:Slide_1001.png"]);
  });

  it("asks before replacing slides, and touches nothing on Cancel", async () => {
    const cancelled = deps(3, { replace: false });
    expect(await saveServerSlides("F", ["a"], cancelled.d)).toBe("cancelled");
    expect(cancelled.calls).toEqual(["ask:3"]);

    const replaced = deps(3);
    expect(await saveServerSlides("F", ["a"], replaced.d)).toBe("saved");
    expect(replaced.calls).toEqual(["ask:3", "fetch:a", "remove:F", "meta:F", "save:Slide_1000.png"]);
  });

  it("clears a folder that holds only trash or metadata, without asking", async () => {
    const { d, calls } = deps(0, { exists: true });
    await saveServerSlides("F", ["a"], d);
    expect(calls).toEqual(["fetch:a", "remove:F", "meta:F", "save:Slide_1000.png"]);
  });

  it("leaves the old folder alone when an image cannot be had, after three tries", async () => {
    const { d, calls } = deps(2, { failUrl: "b" });
    expect(await saveServerSlides("F", ["a", "b"], d)).toBe("failed");
    expect(calls.filter((c) => c === "fetch:b")).toHaveLength(3);
    expect(calls.some((c) => c.startsWith("remove") || c.startsWith("meta") || c.startsWith("save"))).toBe(false);
  });

  it("stops before writing when the user leaves during the downloads", async () => {
    const { d, calls } = deps(2);
    const stop = new AbortController();
    const fetch = d.fetchAsPng;
    d.fetchAsPng = async (url) => {
      stop.abort();
      return fetch(url);
    };
    expect(await saveServerSlides("F", ["a", "b", "c"], d, stop.signal)).toBe("cancelled");
    expect(calls.some((c) => c.startsWith("remove") || c.startsWith("meta") || c.startsWith("save"))).toBe(false);
  });
});
