import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGN_IN_REQUIRED, setSignInRecheck, workerFetch } from "./workerFetch";

const refusal = () => new Response(JSON.stringify({ success: false, error: SIGN_IN_REQUIRED }), { status: 401 });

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

  it("re-checks the sign-in after a sign-in refusal and retries the same request once", async () => {
    const recheck = vi.fn(async () => true);
    setSignInRecheck(recheck);
    fetchSpy
      .mockResolvedValueOnce(refusal())
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const init = { method: "POST", body: "{}" };
    const res = await workerFetch("/api/x", init);
    expect(await res.text()).toBe("ok");
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls).toEqual([["/api/x", init], ["/api/x", init]]);
  });

  it("returns a second refusal as it is", async () => {
    setSignInRecheck(async () => true);
    fetchSpy.mockImplementation(async () => refusal());
    expect((await workerFetch("/api/x")).status).toBe(401);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("does not retry when the re-check finds no working sign-in", async () => {
    setSignInRecheck(async () => false);
    fetchSpy.mockResolvedValueOnce(refusal());
    const res = await workerFetch("/api/x");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, error: SIGN_IN_REQUIRED });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("passes a 401 without the refusal code (relayed from upstream) straight through", async () => {
    const recheck = vi.fn(async () => true);
    setSignInRecheck(recheck);
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ code: 401, message: "expired" }), { status: 401 }));
    fetchSpy.mockResolvedValueOnce(new Response("not json", { status: 401 }));
    expect((await workerFetch("/api/yanhe2/x")).status).toBe(401);
    expect((await workerFetch("/api/yanhe2/y")).status).toBe(401);
    expect(recheck).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
