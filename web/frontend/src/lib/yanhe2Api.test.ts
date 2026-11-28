import { afterEach, describe, expect, it, vi } from "vitest";
import { clearYanhe2TermsForTests, findYanhe2CourseByCode, getYanhe2Profile, getYanhe2Terms, verifyYanhe2 } from "./yanhe2Api";

const NOW = 1_800_000_000_000;

function jwt(claims: object): string {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${part({ alg: "HS256" })}.${part(claims)}.c2ln`;
}
const live = jwt({ account: "1120000000", exp: NOW / 1000 + 60 });
const INFO = { code: 200, params: { id: 7, tenant_id: 21, phone: "fixture-phone", realname: " Fixture " } };

function answer(status: number, body?: unknown) {
  const fetchSpy = vi.fn(async () => new Response(body === undefined ? "" : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

afterEach(() => vi.unstubAllGlobals());

describe("getYanhe2Profile", () => {
  it("asks infosimple through the Worker with the JWT", async () => {
    const fetchSpy = answer(200, INFO);
    expect(await getYanhe2Profile(live)).toEqual({
      kind: "ok", data: { userId: 7, tenantId: 21, playSigningPhone: "fixture-phone", name: "Fixture" },
    });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/yanhe2/userapi/v1/infosimple");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${live}`);
  });

  it("tells a refusal from no answer", async () => {
    answer(403);
    expect((await getYanhe2Profile(live)).kind).toBe("rejected");
    answer(200, { code: 401, params: null });
    expect((await getYanhe2Profile(live)).kind).toBe("rejected");
    answer(502, { success: false });
    expect((await getYanhe2Profile(live)).kind).toBe("network");
    answer(500, {});
    expect((await getYanhe2Profile(live)).kind).toBe("failed");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect((await getYanhe2Profile(live)).kind).toBe("network");
  });
});

describe("verifyYanhe2", () => {
  const badge = (value = "1120000000") => Promise.resolve(value);

  it("builds the session once aita accepts it for the Yanhekt account", async () => {
    answer(200, INFO);
    expect(await verifyYanhe2(live, badge(), NOW)).toEqual({
      status: "verified",
      session: {
        account: "1120000000", name: "Fixture", expiresAt: NOW + 60_000, jwt: live,
        userId: 7, tenantId: 21, playSigningPhone: "fixture-phone",
      },
    });
  });

  it("refuses another account's session", async () => {
    answer(200, INFO);
    expect((await verifyYanhe2(live, badge("1120000001"), NOW)).status).toBe("account_mismatch");
  });

  it("checks shape and expiry before asking aita", async () => {
    const fetchSpy = answer(200, INFO);
    expect((await verifyYanhe2("not.a.jwt!", badge(), NOW)).status).toBe("unreadable");
    expect((await verifyYanhe2(jwt({ exp: NOW / 1000 + 60 }), badge(), NOW)).status).toBe("unreadable");
    expect((await verifyYanhe2(jwt({ account: "1120000000", exp: NOW / 1000 }), badge(), NOW)).status).toBe("expired");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports a refusal and an outage apart", async () => {
    answer(403);
    expect((await verifyYanhe2(live, badge(), NOW)).status).toBe("rejected");
    answer(504, {});
    expect((await verifyYanhe2(live, badge(), NOW)).status).toBe("unavailable");
  });
});

describe("Yanhe 2.0 course search", () => {
  afterEach(() => clearYanhe2TermsForTests());

  const TERMS = { code: 0, list: [{ id: 42, term_name: "2026-2027-1", year: "2026-2027", season: "1", current: true }] };
  const COURSES = { code: 0, data: { total: "1", list: [{ id: 8, title: "大学物理实验", kcwybm: "K-1", term_name: "2026-2027-1" }] } };

  function serve() {
    const fetchSpy = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.includes("/search-term") ? TERMS : COURSES), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    return () => fetchSpy.mock.calls.map(([url]) => new URL(url as string, "https://learn.example"));
  }

  it("searches by name in the term, through the Worker, and reads the terms once", async () => {
    const urls = serve();
    const key = { courseCode: "K-1", title: "大学物理实验", teachers: [], termName: "2026-2027-1" };
    expect(await findYanhe2CourseByCode(live, key)).toMatchObject({ kind: "ok", data: { courseId: "8" } });
    await findYanhe2CourseByCode(live, key);
    const [terms, search, again] = urls();
    expect(terms.pathname).toBe("/api/yanhe2/courseapi/v2/schedule/search-term");
    expect(Object.fromEntries(terms.searchParams)).toEqual({ tenant: "21" });
    expect(search.pathname).toBe("/api/yanhe2/courseapi/v3/multi-search/get-course-list");
    expect(Object.fromEntries(search.searchParams)).toEqual({ tenant: "21", title: "大学物理实验", page: "1", per_page: "200", term: "42" });
    expect(again.pathname).toBe(search.pathname);
    expect(urls()).toHaveLength(3);
  });

  it("does not keep a failed term list", async () => {
    answer(502, {});
    expect((await getYanhe2Terms(live)).kind).toBe("network");
    const urls = serve();
    expect((await getYanhe2Terms(live)).kind).toBe("ok");
    expect(urls()).toHaveLength(1);
  });
});
