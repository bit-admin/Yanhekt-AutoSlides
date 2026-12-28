import { describe, expect, it } from "vitest";
import { returnToRelay, type VideoStream } from "../streamUrls";
import { parseAitaRecording, recordingDate } from "./recording";

const CAMERA = "https://aita.yanhekt.cn/play/2/vod3/2026/09/21/51230000/1/Video1/Video1.m3u8";
const body = (preview: unknown, audio: unknown = {}) => ({
  code: 0,
  data: {
    video_list: { "0": { type: "4", preview_url: "https://aita.yanhekt.cn/play/default/a.mp4" }, "1": { type: "2", preview_url: null }, "2": { type: "3", preview_url: preview } },
    audio_list: audio,
  },
});

describe("a recording on aita", () => {
  it("takes the camera by type, the screen beside it, and the microphone", () => {
    expect(parseAitaRecording(body(CAMERA, { "0": { url: "https://aita.yanhekt.cn/play/2/x/SubAudio/1.aac" } }))).toEqual({
      camera: "/play/2/vod3/2026/09/21/51230000/1/Video1/Video1.m3u8",
      screen: "/play/2/vod3/2026/09/21/51230000/1/VGA/VGA.m3u8",
      mic: "/play/2/x/SubAudio/1.aac",
    });
  });

  it("is none for another host, another file or no answer", () => {
    for (const preview of ["https://example.com/play/2/a/Video1/Video1.m3u8", "https://aita.yanhekt.cn/play/a.mp4", null, 7]) {
      expect(parseAitaRecording(body(preview))).toBeNull();
    }
    expect(parseAitaRecording(null)).toBeNull();
    expect(parseAitaRecording({ code: 403 })).toBeNull();
  });

  it("reads the recording's date, escaped slashes too, and none where there is none", () => {
    expect(recordingDate("https:\\/\\/cvideo.yanhekt.cn\\/vod\\/2024\\/11\\/26\\/1\\/a.m3u8")).toBe("2024-11-26");
    expect(recordingDate("/play/2/new-storage/a.m3u8")).toBeNull();
    expect(recordingDate(undefined)).toBeNull();
  });
});

it("puts every stream back on the relay, once", () => {
  const stream = (url: string, relay_url?: string): VideoStream => ({ type: "screen", name: "Screen", url, original_url: "", relay_url });
  const streams = { a: stream("aita-a", "/hls/a"), b: stream("aita-b", "/hls/b") };
  expect(returnToRelay(streams)).toBe(true);
  expect([streams.a.url, streams.b.url]).toEqual(["/hls/a", "/hls/b"]);
  expect(returnToRelay(streams)).toBe(false);
});
