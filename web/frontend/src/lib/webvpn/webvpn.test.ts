import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HlsConfig, LoaderConfiguration, LoaderContext } from "hls.js";
import { AITA, ownOrigin, ownRoot, relayUrl, webvpnAddress } from "./address";
import { md5 } from "./md5";
import { editionFetch, fetchAitaMedia, signMediaAs, signPlayUrl } from "./media";
import { EditionLoader, mediaRoute, onAitaFailing } from "./loader";

const HOST = "77726476706e69737468656265737421";
const WHO = { userId: 10001, tenantId: 21, playSigningPhone: "13800138000" };
const PATH = "/play/2/vod3/2026/09/21/51230000/1/Video1/";

function insideWebvpn(hex: string): void {
  vi.stubGlobal("__vpn_app_hostname_data", hex);
  vi.stubGlobal("__vpn_app_protocol_data", "https");
  vi.stubGlobal("__vpn_app_port_data", "");
}

beforeEach(() => signMediaAs(() => WHO));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onAitaFailing(null);
});

describe("addresses", () => {
  it("names aita as WebVPN does", async () => {
    expect(await webvpnAddress("https://aita.yanhekt.cn/x?a=1#b")).toBe(`${AITA}/x?a=1#b`);
  });

  it("carries a port, and a host longer than one AES block", async () => {
    const address = await webvpnAddress("http://a-rather-long-host-name.example.com:8080/");
    expect(address).toMatch(new RegExp(`^https://webvpn\\.bit\\.edu\\.cn/http-8080/${HOST}[0-9a-f]{70}/$`));
    insideWebvpn(address.split("/")[4]);
    expect(await ownOrigin()).toBe("https://a-rather-long-host-name.example.com");
    expect(ownRoot()).toBe(`https://webvpn.bit.edu.cn/https/${address.split("/")[4]}`);
  });
});

describe("signing", () => {
  it("has MD5 right at every padding length", () => {
    const known: [number, string][] = [
      [0, "d41d8cd98f00b204e9800998ecf8427e"],
      [1, "0cc175b9c0f1b6a831c399e269772661"],
      [55, "4d02c574d02a9408afd4e5781bb137dc"],
      [56, "ec200d6da2f7cb4f47fa851cce3b67e2"],
      [63, "056213a45589f4f1ea03b76603d87234"],
      [64, "c9e19a401f6aa5ea9575a3b0ffb70284"],
      [65, "352c998b25789e5387d46ad922b77f7a"],
      [119, "ee08756aad5505694700d040da615828"],
      [120, "f769e954c1dd27fba71b0bd332b4acc9"],
      [200, "42e0fc1bb2654c24f2515fb082b1810a"],
    ];
    for (const [length, digest] of known) expect(md5("aita/".repeat(40).slice(0, length))).toBe(digest);
  });

  it("matches the golden vector", () => {
    expect(signPlayUrl(`${AITA}${PATH}Video1.m3u8`, WHO, 1700000000)).toBe(
      `${AITA}${PATH}Video1.m3u8?t=10001-1700000000-8fe2ba7907c0093a7e04cd17e3a32e91`,
    );
  });

  it("never signs one path twice with the same second", () => {
    const seconds = [100, 100, 100, 101, 101].map((now) => signPlayUrl(`${AITA}${PATH}same.ts`, WHO, now).split("-")[1]);
    expect(seconds.slice(0, 3)).toEqual(["100", "99", "98"]);
    expect(new Set(seconds).size).toBe(5);
  });
});

const reply = (status: number, body = "", url = "", headers?: HeadersInit) =>
  Object.defineProperty(new Response(status === 204 ? null : body, { status, headers }), "url", { value: url });

describe("aita's media", () => {
  it("names aita as referrer and signs again after a 403", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply(403)).mockResolvedValueOnce(reply(200, "ts"));
    vi.stubGlobal("fetch", fetch);
    expect((await fetchAitaMedia(`${AITA}${PATH}retry.ts`)).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1]).toMatchObject({ referrer: `${AITA}/`, credentials: "same-origin" });
    expect(fetch.mock.calls[0][0]).not.toBe(fetch.mock.calls[1][0]);
  });

  it("tells WebVPN's login page from media", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, "<html>", "https://webvpn.bit.edu.cn/login")));
    expect((await fetchAitaMedia(`${AITA}${PATH}a.ts`)).status).toBe(440);
  });

  it("reads the relay under this site's own address, and tells the login page there too", async () => {
    insideWebvpn(`${HOST}abcd`);
    const fetch = vi.fn().mockResolvedValueOnce(reply(200, "#EXTM3U")).mockResolvedValueOnce(reply(200, "<html>", "https://webvpn.bit.edu.cn/login"));
    vi.stubGlobal("fetch", fetch);
    const url = "https://webvpn.bit.edu.cn/hls/vod/a.m3u8";
    expect((await editionFetch(url)).status).toBe(200);
    expect(fetch.mock.calls[0][0]).toBe(`https://webvpn.bit.edu.cn/https/${HOST}abcd/hls/vod/a.m3u8`);
    expect((await editionFetch(url)).status).toBe(440);
  });

  it("asks nothing without a session", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    signMediaAs(() => null);
    expect((await fetchAitaMedia(`${AITA}${PATH}a.ts`)).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("answers a HEAD with the size a range names", async () => {
    const fetch = vi.fn(async () => reply(206, "x", "", { "Content-Range": "bytes 0-0/144850824" }));
    vi.stubGlobal("fetch", fetch);
    const head = await editionFetch(`${AITA}/play/2/x/SubAudio/1.aac`, { method: "HEAD" });
    expect(head.headers.get("Content-Length")).toBe("144850824");
    expect(fetch).toHaveBeenCalledWith(`${AITA}/play/2/x/SubAudio/1.aac`, expect.objectContaining({ method: "GET" }));
  });
});

const CONFIG = { loadPolicy: { maxTimeToFirstByteMs: Infinity, maxLoadTimeMs: 20_000 } } as unknown as LoaderConfiguration;
function start(url: string) {
  const callbacks = { onSuccess: vi.fn(), onError: vi.fn(), onTimeout: vi.fn(), onAbort: vi.fn() };
  const loader = new EditionLoader({} as HlsConfig);
  loader.load({ url, responseType: "arraybuffer" } as LoaderContext, CONFIG, callbacks);
  return { loader, callbacks };
}
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

describe("the loader", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("knows its three routes", () => {
    insideWebvpn(`${HOST}abcd`);
    expect(mediaRoute(`${AITA}${PATH}a.ts`)).toBe("aita");
    expect(mediaRoute("https://clive9.yanhekt.cn/live/a.m3u8")).toBe("live");
    expect(mediaRoute("https://webvpn.bit.edu.cn/hls/vod/a.ts")).toBe("relay");
    expect(relayUrl("https://webvpn.bit.edu.cn/hls/vod/a.ts?sid=1&p=5")).toBe(`https://webvpn.bit.edu.cn/https/${HOST}abcd/hls/vod/a.ts?sid=1&p=5`);
  });

  it("answers with the address asked for, not the signed one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, "four")));
    const { callbacks } = start(`${AITA}${PATH}ok.ts`);
    await settle();
    const [response, stats] = callbacks.onSuccess.mock.calls[0];
    expect(response.url).toBe(`${AITA}${PATH}ok.ts`);
    expect(response.data.byteLength).toBe(4);
    expect(stats.loaded).toBe(4);
  });

  it("stays silent when destroyed, so an error is not taken for an abort", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(500)));
    const { loader, callbacks } = start(`${AITA}${PATH}bad.ts`);
    callbacks.onError.mockImplementation(() => loader.destroy());
    await settle();
    expect(callbacks.onError).toHaveBeenCalledTimes(1);
    expect(callbacks.onError.mock.calls[0][0].code).toBe(500);
    expect(callbacks.onAbort).not.toHaveBeenCalled();
  });

  it("does not take a limit of Infinity for none left, and gives up on a request nobody answers", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const { callbacks } = start(`${AITA}${PATH}hang.m3u8`);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(callbacks.onTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(callbacks.onTimeout).toHaveBeenCalledTimes(1);
  });

  const failWith = async (...statuses: number[]) => {
    const failing = vi.fn();
    onAitaFailing(failing);
    for (const status of statuses) {
      vi.stubGlobal("fetch", vi.fn(async () => reply(status, "x")));
      start(`${AITA}${PATH}f.ts`);
      await settle();
    }
    await vi.advanceTimersByTimeAsync(1);
    return failing.mock.calls.length;
  };

  it("reports aita after two failures in a row, once, or at once when a file is missing", async () => {
    expect(await failWith(500)).toBe(0);
    expect(await failWith(500, 200, 500)).toBe(0);
    expect(await failWith(500, 500, 500)).toBe(1);
    expect(await failWith(404)).toBe(1);
  });

  it("does not send the player to the relay when WebVPN itself has signed out", async () => {
    const failing = vi.fn();
    onAitaFailing(failing);
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, "<html>", "https://webvpn.bit.edu.cn/login")));
    for (let i = 0; i < 3; i++) { start(`${AITA}${PATH}g.ts`); await settle(); }
    await vi.advanceTimersByTimeAsync(1);
    expect(failing).not.toHaveBeenCalled();
  });
});
