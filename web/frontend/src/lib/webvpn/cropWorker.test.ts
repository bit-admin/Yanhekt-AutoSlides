import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../workers/autoCrop.worker?worker&url", () => ({ default: "https://webvpn.example/assets/crop.txt" }));

const SCRIPT = "self.onmessage=()=>{}";
const PAGE = "<!doctype html>";

function answers(...bodies: (string | number)[]) {
  const asked: (string | undefined)[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = bodies[asked.push(init.cache) - 1];
    return typeof body === "number" ? new Response("", { status: body }) : new Response(body);
  });
  return asked;
}

describe("Auto Crop's worker inside WebVPN", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("Worker", class { constructor(readonly url: string) {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("downloads its script once", async () => {
    const asked = answers(SCRIPT);
    const { startCropWorker } = await import("./cropWorker");
    await Promise.all([startCropWorker(), startCropWorker()]);
    await startCropWorker();
    expect(asked).toEqual(["default"]);
  });

  it("never runs a page sent instead, and asks past the cache", async () => {
    const asked = answers(PAGE, SCRIPT);
    const { startCropWorker } = await import("./cropWorker");
    await startCropWorker();
    expect(asked).toEqual(["default", "reload"]);
  });

  it("asks again next time after failing", async () => {
    const asked = answers(503, PAGE, SCRIPT);
    const { startCropWorker } = await import("./cropWorker");
    await expect(startCropWorker()).rejects.toThrow("A page came");
    await startCropWorker();
    expect(asked).toHaveLength(3);
  });
});
