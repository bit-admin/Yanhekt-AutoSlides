import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, finalizeApp } from "../app";
import type { Env } from "../env";
import { appLine, composeSupportMail, displayName, newReference } from "../lib/supportMail";
import { checkSupportRequest, cleanClientInfo, MESSAGE_MAX } from "../../shared/support";

const app = finalizeApp(createApp());
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

const TOKEN = "0123456789abcdef0123456789abcdef";
const BADGE = "1120000000";
const TO = "help@example.com";
const DOMAIN = "notify.example.com";

const goodBody = {
  product: "desktop",
  category: "bug",
  subject: "Slides stop at the second page",
  message: "Extraction stops after the second slide every time.",
  client: { version: "5.3.1", os: "darwin", arch: "arm64", electron: "45.4.1", locale: "zh-CN", timeZone: "Asia/Shanghai" },
};

function mailEnv(send: (m: EmailMessageBuilder) => Promise<unknown> = async () => ({ messageId: "x" })) {
  const sent: EmailMessageBuilder[] = [];
  const env = {
    ASSETS: { fetch: async () => new Response("asset") },
    SUPPORT_TO: TO,
    SUPPORT_FROM_DOMAIN: DOMAIN,
    SUPPORT_MAIL: {
      send: async (m: EmailMessageBuilder) => {
        sent.push(m);
        return send(m);
      },
    },
  } as unknown as Env;
  return { env, sent };
}

/** Yanhekt's /v1/user, as the Worker's own fetch sees it. */
function yanhekt(answer: () => Promise<Response> | Response) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    calls.push(String(input));
    return answer();
  });
  return calls;
}

const userAnswer = (badge: string = BADGE, nickname = "张三") => () =>
  Response.json({ code: 0, data: { badge, nickname } });

function call(env: Env, path: string, init: RequestInit = {}, token: string | null = TOKEN) {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return app.fetch(new Request(`https://www.example.com${path}`, { ...init, headers }), env, ctx);
}

const post = (env: Env, body: unknown, token: string | null = TOKEN) =>
  call(env, "/api/support", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }, token);

afterEach(() => vi.unstubAllGlobals());

describe("/api/support/identity", () => {
  it("answers who the message would come from", async () => {
    const calls = yanhekt(userAnswer());
    const res = await call(mailEnv().env, "/api/support/identity");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "张三", badge: BADGE, replyTo: `${BADGE}@bit.edu.cn` });
    expect(calls).toEqual(["https://cbiz.yanhekt.cn/v1/user"]);
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("is 503 when the mail service is not set up", async () => {
    const calls = yanhekt(userAnswer());
    for (const drop of ["SUPPORT_MAIL", "SUPPORT_TO", "SUPPORT_FROM_DOMAIN"] as const) {
      const { env } = mailEnv();
      delete (env as unknown as Record<string, unknown>)[drop];
      const res = await call(env, "/api/support/identity");
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "unavailable" });
    }
    expect(calls).toEqual([]);
  });

  it("refuses a missing or malformed token without asking Yanhekt", async () => {
    const calls = yanhekt(userAnswer());
    expect((await call(mailEnv().env, "/api/support/identity", {}, null)).status).toBe(401);
    expect((await call(mailEnv().env, "/api/support/identity", {}, "not-a-token")).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("tells a refused token from an unreachable Yanhekt", async () => {
    yanhekt(() => Response.json({ code: 61101113, message: "unauthorized" }));
    const refused = await call(mailEnv().env, "/api/support/identity");
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: "bad-token" });

    yanhekt(() => Promise.reject(new TypeError("network")));
    const down = await call(mailEnv().env, "/api/support/identity");
    expect(down.status).toBe(502);
    expect(await down.json()).toEqual({ error: "upstream-unavailable" });

    yanhekt(() => new Response("<html>busy</html>", { status: 503 }));
    expect((await call(mailEnv().env, "/api/support/identity")).status).toBe(502);
  });

  it("refuses an account whose badge cannot make a mail address", async () => {
    yanhekt(userAnswer("a.b@c"));
    const res = await call(mailEnv().env, "/api/support/identity");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "unsupported-account" });
  });

  it("allows GET only", async () => {
    const res = await call(mailEnv().env, "/api/support/identity", { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET");
  });
});

describe("POST /api/support", () => {
  it("sends one email from the badge, to the support address, Reply-To the school address", async () => {
    yanhekt(userAnswer());
    const { env, sent } = mailEnv();
    const res = await post(env, goodBody);
    expect(res.status).toBe(200);
    const { reference } = (await res.json()) as { reference: string };
    expect(reference).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(sent).toHaveLength(1);
    const mail = sent[0];
    expect(mail.from).toEqual({ email: `${BADGE}@${DOMAIN}`, name: "张三 via AutoSlides" });
    expect(mail.to).toBe(TO);
    expect(mail.replyTo).toEqual({ email: `${BADGE}@bit.edu.cn`, name: "张三" });
    expect(mail.subject).toBe(`[AutoSlides Desktop · Bug] Slides stop at the second page (#${reference})`);
    expect(mail.text).toContain("App: AutoSlides Desktop 5.3.1 (macOS, arm64, Electron 45.4.1)");
    expect(mail.text).toContain(goodBody.message);
    expect(mail.headers).toEqual({
      "X-AutoSlides-Product": "desktop",
      "X-AutoSlides-Category": "bug",
      "X-AutoSlides-Reference": reference,
    });
  });

  it("checks the body before asking Yanhekt", async () => {
    const calls = yanhekt(userAnswer());
    const { env, sent } = mailEnv();
    const cases: [unknown, string][] = [
      [{ ...goodBody, product: "mobile" }, "product"],
      [{ ...goodBody, category: "spam" }, "category"],
      [{ ...goodBody, subject: "   " }, "subject"],
      [{ ...goodBody, subject: "x".repeat(121) }, "subject"],
      [{ ...goodBody, message: "short" }, "message"],
      [{ ...goodBody, message: "x".repeat(MESSAGE_MAX + 1) }, "message"],
      [[], "body"],
    ];
    for (const [body, field] of cases) {
      const res = await post(env, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad-request", field });
    }
    const notJson = await call(env, "/api/support", { method: "POST", body: "{" });
    expect(await notJson.json()).toEqual({ error: "bad-request", field: "body" });
    expect(calls).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("refuses an oversized body", async () => {
    yanhekt(userAnswer());
    const res = await post(mailEnv().env, { ...goodBody, message: "x".repeat(70 * 1024) });
    expect(res.status).toBe(413);
  });

  it("sends nothing for a refused token", async () => {
    yanhekt(() => Response.json({ code: 61101113 }));
    const { env, sent } = mailEnv();
    expect((await post(env, goodBody)).status).toBe(401);
    expect(sent).toEqual([]);
  });

  it("answers 502 send-failed when the mail service throws", async () => {
    yanhekt(userAnswer());
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { env } = mailEnv(async () => {
      throw Object.assign(new Error("destination not verified: help@example.com"), { code: "E_RECIPIENT_NOT_ALLOWED" });
    });
    const res = await post(env, goodBody);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "send-failed" });
    expect(errors).toHaveBeenCalledWith("[support] send failed", "E_RECIPIENT_NOT_ALLOWED");
    errors.mockRestore();
  });

  it("allows POST only", async () => {
    const res = await call(mailEnv().env, "/api/support");
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("POST");
  });
});

describe("support mail", () => {
  const request = checkSupportRequest(goodBody);
  if (!request.ok) throw new Error("fixture");

  it("escapes everything the user typed in the HTML and keeps the subject to one line", () => {
    const checked = checkSupportRequest({
      ...goodBody,
      subject: "<b>Bold</b>\r\nBcc: someone@example.com",
      message: "<script>alert(1)</script> & more text here",
    });
    if (!checked.ok) throw new Error("fixture");
    const mail = composeSupportMail({
      request: checked.request,
      badge: BADGE,
      name: 'Eve" <evil@example.com>',
      reference: "ABCDEFGH",
      sentAt: new Date("2026-12-15T12:00:00Z"),
      to: TO,
      fromDomain: DOMAIN,
    })!;
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.subject).toContain("<b>Bold</b> Bcc: someone@example.com");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more");
    expect(mail.html).toContain("&lt;b&gt;Bold&lt;/b&gt;");
    expect(mail.from).toEqual({ email: `${BADGE}@${DOMAIN}`, name: "Eve evil@example.com via AutoSlides" });
    expect(mail.text).toContain("Sent: 2026-12-15T12:00:00Z");
  });

  it("falls back to the badge when the account has no name", () => {
    const mail = composeSupportMail({
      request: request.request,
      badge: "AB12",
      name: "  ",
      reference: "ABCDEFGH",
      sentAt: new Date(),
      to: TO,
      fromDomain: DOMAIN,
    })!;
    expect(mail.from).toEqual({ email: `ab12@${DOMAIN}`, name: "AB12 via AutoSlides" });
    expect(mail.replyTo).toEqual({ email: "ab12@bit.edu.cn", name: "AB12" });
  });

  it("describes the app", () => {
    expect(appLine("web", {})).toBe("AutoSlides Web");
    expect(appLine("desktop", {})).toBe("AutoSlides Desktop (version not given)");
    expect(appLine("desktop", { version: "5.3.1", os: "win32", arch: "x64" })).toBe("AutoSlides Desktop 5.3.1 (Windows, x64)");
  });

  it("keeps display names short and quote-free", () => {
    expect(displayName("a".repeat(100))).toHaveLength(64);
    expect(displayName('x"y\\z<w>')).toBe("xyzw");
  });

  it("makes references from an unambiguous alphabet", () => {
    expect(newReference(() => new Uint8Array([0, 1, 8, 18, 21, 27, 31, 255]))).toBe("018JNVZZ");
  });

  it("drops client details that do not look like what they claim", () => {
    expect(
      cleanClientInfo({
        version: "5.3.1-beta.2",
        os: "freebsd",
        arch: "x64",
        electron: "45.4.1\nInjected: yes",
        browser: "Mozilla/5.0 (Macintosh)",
        locale: "zh-CN",
        timeZone: "Asia/Shanghai",
        extra: "ignored",
      }),
    ).toEqual({ version: "5.3.1-beta.2", arch: "x64", browser: "Mozilla/5.0 (Macintosh)", locale: "zh-CN", timeZone: "Asia/Shanghai" });
    expect(cleanClientInfo("nope")).toEqual({});
  });
});
