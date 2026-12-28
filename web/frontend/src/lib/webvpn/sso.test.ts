import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AITA } from "./address";
import { jwtInCookies, spendTicket, yanhe2Jwt, yanhektTicket } from "./sso";

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJhY2NvdW50IjoiQSJ9.c2ln";
const TICKET = "ST-1-fixtureFIXTURE.fixture_1-sso";
const COOKIE = `PHPSESSID=x; _token=${encodeURIComponent(`${"0".repeat(64)}a:2:{i:0;s:6:"_token";i:1;s:${JWT.length}:"${JWT}";}`)}; tenant_code=21`;
const reply = (body: string, url: string, status = 200) =>
  Object.defineProperty(new Response(body, { status }), "url", { value: url });
const answers = (...list: Response[]) => {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
  for (const response of list) fetch.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const SSO = "https://webvpn.bit.edu.cn/https/77726476706e69737468656265737421e3e44ed225397c1e7b0c9ce29b5b/cas/login";

afterEach(() => vi.unstubAllGlobals());

describe("the Yanhekt ticket", () => {
  it("is read from CAS's form, asked for inside WebVPN", async () => {
    const fetch = answers(reply(`<form method="post"><input type="hidden" name="ticket" value="${TICKET}"/></form>`, SSO));
    expect(await yanhektTicket()).toBe(TICKET);
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(SSO);
    expect(url.searchParams.get("service")).toBe("https://cbiz.yanhekt.cn/v1/cas/callback");
    expect(url.searchParams.get("method")).toBe("POST");
  });

  it("is null when either sign-in has ended, and an error when CAS is down", async () => {
    answers(reply('<p id="login-page-flowkey">e1s1</p>', SSO), reply("", "https://webvpn.bit.edu.cn/login"), reply("", SSO, 502));
    expect(await yanhektTicket()).toBeNull();
    expect(await yanhektTicket()).toBeNull();
    await expect(yanhektTicket()).rejects.toThrow();
  });
});

describe("the Yanhe 2.0 JWT", () => {
  it("is found in the cookie, whose decoded value has semicolons", () => {
    expect(jwtInCookies(COOKIE)).toBe(JWT);
    expect(jwtInCookies("PHPSESSID=x; my_token=eyJa.b.c")).toBeNull();
  });

  it("comes after both sign-in requests, and only aita's cookies are read", async () => {
    const fetch = answers(reply("", `${AITA}/yjlogin/`), reply("", `${AITA}/course`), reply(COOKIE, "https://webvpn.bit.edu.cn/wengine-vpn/cookie"));
    expect(await yanhe2Jwt()).toBe(JWT);
    expect(new URL(fetch.mock.calls[2][0]).searchParams.get("host")).toBe("aita.yanhekt.cn");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("is not taken from an older sign-in when CAS shows its form", async () => {
    const fetch = answers(reply("", `${AITA}/yjlogin/`), reply("", SSO), reply(COOKIE, "https://webvpn.bit.edu.cn/wengine-vpn/cookie"));
    expect(await yanhe2Jwt()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("when WebVPN never answers", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const never = () => new Promise<Response>(() => undefined); // deaf to the abort too

  it("asks once more, then gives up", async () => {
    const fetch = vi.fn().mockImplementationOnce(never).mockResolvedValueOnce(reply(`<input name="ticket" value="${TICKET}">`, SSO));
    vi.stubGlobal("fetch", fetch);
    const ticket = yanhektTicket();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await ticket).toBe(TICKET);

    vi.stubGlobal("fetch", vi.fn(never));
    const jwt = yanhe2Jwt();
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await jwt).toBeNull();
  });

  it("says so for a ticket, which is not sent twice, even when only the body is missing", async () => {
    const fetch = vi.fn().mockImplementationOnce(never).mockResolvedValueOnce(new Response(new ReadableStream()));
    vi.stubGlobal("fetch", fetch);
    for (let i = 1; i <= 2; i++) {
      const spent = spendTicket(TICKET);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await spent).toEqual({ kind: "no_answer" });
      expect(fetch).toHaveBeenCalledTimes(i);
    }
  });
});

describe("spending the ticket", () => {
  it("tells a token, a pace and a failure apart", async () => {
    const paced = new Response("{}", { status: 429, headers: { "Retry-After": "30" } });
    answers(Response.json({ status: "ok", token: "t" }), paced, Response.json({ status: "failed", reason: "ticket_refused" }, { status: 401 }), new Response("<html>"));
    expect(await spendTicket(TICKET)).toEqual({ kind: "token", token: "t" });
    expect(await spendTicket(TICKET)).toEqual({ kind: "rate_limited", retryAfter: "30" });
    expect(await spendTicket(TICKET)).toEqual({ kind: "failed" });
    expect(await spendTicket(TICKET)).toEqual({ kind: "failed" });
  });
});
