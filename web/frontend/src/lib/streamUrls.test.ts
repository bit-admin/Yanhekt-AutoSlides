import { describe, expect, it } from "vitest";
import { getRecordedPlaybackData, hlsPlaylistUrl } from "./streamUrls";
import type { SessionData } from "./api";

describe("hlsPlaylistUrl", () => {
  it("maps a cvideo address onto the same path under /hls/", () => {
    expect(hlsPlaylistUrl("https://cvideo.yanhekt.cn/vod/2025/09/16/46531323/0/Video1/Video1.m3u8")).toBe(
      "/hls/vod/2025/09/16/46531323/0/Video1/Video1.m3u8",
    );
  });

  it("leaves other addresses alone", () => {
    expect(hlsPlaylistUrl("https://live.example/a.m3u8")).toBe("https://live.example/a.m3u8");
    expect(hlsPlaylistUrl("not a url")).toBe("not a url");
  });
});

describe("getRecordedPlaybackData", () => {
  it("builds both streams with no login token in any URL", () => {
    const session = {
      main_url: "https:\\/\\/cvideo.yanhekt.cn\\/vod\\/2025\\/09\\/16\\/46531323\\/0\\/Video1\\/Video1.m3u8",
      vga_url: "https://cvideo.yanhekt.cn/vod/2025/09/16/46531323/0/VGA/VGA.m3u8",
    } as unknown as SessionData;
    const data = getRecordedPlaybackData(session, "https://cvideo.yanhekt.cn/vod/2025/09/16/46531323/0/SubAudio/a.aac");
    expect(data.streams.main.url).toBe("/hls/vod/2025/09/16/46531323/0/Video1/Video1.m3u8");
    expect(data.streams.vga.url).toBe("/hls/vod/2025/09/16/46531323/0/VGA/VGA.m3u8");
    expect(data.streams.main.original_url).toBe("https://cvideo.yanhekt.cn/vod/2025/09/16/46531323/0/Video1/Video1.m3u8");
    expect(JSON.stringify(data)).not.toMatch(/[?&]t=/);
  });
});
