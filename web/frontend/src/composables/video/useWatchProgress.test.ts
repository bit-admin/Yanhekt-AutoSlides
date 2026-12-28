import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ reportWatchProgress: vi.fn(async () => undefined), getResumePosition: vi.fn(async () => null) }));
vi.mock("../../lib/api", () => api);
vi.mock("../../stores/authStore", () => ({ authStore: { token: { value: "token" } } }));

import { createWatchProgressSync, type WatchProgressSync } from "./useWatchProgress";

let sync: WatchProgressSync | undefined;
let seconds = 0;
let playing = true;

/** Plays for `ms`, the playhead moving with the clock. */
async function play(ms: number): Promise<void> {
  for (let at = 0; at < ms; at += 5_000) {
    if (playing) seconds += 5;
    await vi.advanceTimersByTimeAsync(5_000);
  }
}

function open(webvpn: boolean): void {
  vi.stubGlobal("__WEBVPN__", webvpn);
  sync = createWatchProgressSync({
    sessionId: () => "70001",
    enabled: () => true,
    getCurrentTime: () => seconds,
    isPlaying: () => playing,
  });
  sync.start();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  seconds = 0;
  playing = true;
  api.reportWatchProgress.mockClear();
});
afterEach(() => {
  sync?.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("saving the position while a lecture plays", () => {
  it("saves once a minute in the WebVPN edition", async () => {
    open(true);
    await play(55_000);
    expect(api.reportWatchProgress).not.toHaveBeenCalled();
    await play(125_000);
    expect(api.reportWatchProgress.mock.calls).toEqual([["70001", 60, "token"], ["70001", 120, "token"], ["70001", 180, "token"]]);
  });

  it("does not repeat itself while paused", async () => {
    open(true);
    await play(30_000);
    playing = false;
    await play(300_000);
    expect(api.reportWatchProgress).toHaveBeenCalledTimes(1);
  });

  it("asks nothing extra on the main site, whose segments carry the position", async () => {
    open(false);
    await play(300_000);
    expect(api.reportWatchProgress).not.toHaveBeenCalled();
  });
});
