import { afterEach, describe, expect, it, vi } from "vitest";

describe("the AI provider setting", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("keeps a custom provider on the main site, never in the WebVPN edition", async () => {
    localStorage.setItem("autoslides.config", JSON.stringify({ aiServiceType: "custom" }));
    for (const [webvpn, type] of [[false, "custom"], [true, "builtin"]] as const) {
      vi.stubGlobal("__WEBVPN__", webvpn);
      vi.resetModules();
      expect((await import("./configStore")).configStore.aiServiceType).toBe(type);
    }
  });
});
