import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSignInRecheck, workerFetch } from "./workerFetch";

const fetchSpy = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("workerFetch", () => {
  it("passes every answer but a 401 straight through, without a re-check", async () => {
    const recheck = vi.fn(async () => true);
    setSignInRecheck(recheck);
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 403 }));
    expect((await workerFetch("/api/x")).status).toBe(403);
    expect(recheck).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("re-checks the sign-in after a 401 and retries the same request once", async () => {
    const recheck = vi.fn(async () => true);
    setSignInRecheck(recheck);
    fetchSpy
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const init = { method: "POST", body: "{}" };
    const res = await workerFetch("/api/x", init);
    expect(await res.text()).toBe("ok");
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls).toEqual([["/api/x", init], ["/api/x", init]]);
  });

  it("returns a second 401 as it is", async () => {
    setSignInRecheck(async () => true);
    fetchSpy.mockResolvedValue(new Response("{}", { status: 401 }));
    expect((await workerFetch("/api/x")).status).toBe(401);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("does not retry when the re-check finds no working sign-in", async () => {
    setSignInRecheck(async () => false);
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    expect((await workerFetch("/api/x")).status).toBe(401);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
