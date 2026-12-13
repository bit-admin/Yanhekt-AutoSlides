import { afterEach, expect, it, vi } from "vitest";
import { createDecipheriv } from "node:crypto";
import worker from "../index";
import { createApp } from "../app";
import { openRememberedSignIn, sealRememberedSignIn } from "../lib/rememberedSignIn";
import type { LoginResponse } from "../../shared/login";

const cas = "https://sso.bit.edu.cn/cas/login";
const cbiz = "https://cbiz.yanhekt.cn/v1/cas/callback";
const aita = "https://aita.yanhekt.cn";
const service = aita + "/casapi/index.php?r=auth/login&auType=cas";
const account = "fixture-user";
const secret = "fixture-key";
const token = "a".repeat(32);
const fields = '<p id="login-croypto">AAAAAAAAAAAAAAAAAAAAAA==</p><p id="login-page-flowkey">execution</p>';
const redirect = (location: string, cookie?: string) => new Response(null, {
  status: 302, headers: { Location: location, ...(cookie && { "Set-Cookie": cookie }) },
});
afterEach(() => vi.unstubAllGlobals());

// All upstreams are fixtures. No credentials, SMS or requests leave the test.
function fixtures(mode: "password" | "sms" | "new form" | "offsite" | "wrong account" | "other badge" | "no badge" | "rejected" | "profile redirect") {
  const payload = Buffer.from(JSON.stringify({ account: mode === "wrong account" ? "other" : account, exp: Date.now() / 1000 + 600 })).toString("base64url");
  const jwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`;
  const calls = { passwords: 0, sends: 0, secondary: 0, profile: 0, unexpected: [] as string[] };
  vi.stubGlobal("fetch", async (raw: string, init: RequestInit) => {
    const url = new URL(raw);
    const headers = new Headers(init.headers);
    if (url.origin === aita) {
      calls.secondary++;
      expect(init.method ?? "GET").toBe("GET");
      expect(init.body).toBeUndefined();
      if (raw === aita + "/userapi/v1/infosimple") {
        expect(headers.get("Authorization")).toBe(`Bearer ${jwt}`);
        expect(headers.has("Cookie")).toBe(false);
        expect(init.redirect).toBe("manual");
        if (mode === "profile redirect") return redirect("https://example.invalid/profile");
        return Response.json({ code: mode === "rejected" ? 403 : 200, params: { id: 1, tenant_id: 21, phone: "fixture-phone", realname: "Fixture Name" } });
      }
      expect(init.redirect).toBe("manual");
      if (!url.searchParams.get("auType")) {
        expect(headers.has("Cookie")).toBe(false);
        return redirect("/yjlogin", "PHPSESSID=fixture; Path=/");
      }
      expect(headers.get("Cookie")).toBe("PHPSESSID=fixture");
      if (url.searchParams.has("forward")) return redirect(cas + "?service=" + encodeURIComponent(service));
      if (url.searchParams.has("ticket")) return redirect(service);
      return redirect("/course", `_token=${encodeURIComponent(`yii:\"${jwt}\";`)}; Path=/; Max-Age=600`);
    }
    if (raw.startsWith(cbiz + "?ticket=")) return redirect(`https://www.yanhekt.cn/?token=${token}`);
    if (raw === "https://cbiz.yanhekt.cn/v1/user") {
      calls.profile++;
      expect(headers.get("Authorization")).toBe(`Bearer ${token}`);
      // The ticket is bound to this badge, not the typed username.
      if (mode === "no badge") return Response.json({ code: 401 });
      return Response.json({ code: 0, data: { badge: mode === "other badge" ? "other" : account, nickname: "Fixture" } });
    }
    if (url.origin === new URL(cas).origin) {
      if (url.pathname.includes("findCaptchaCount")) return Response.json({});
      if (url.pathname.endsWith("getPhoneNumberByUserId")) return Response.json({ tel: "fixture-handle" });
      if (url.pathname.endsWith("sendSmsCode")) { calls.sends++; return Response.json({ code: 200 }); }
      if (url.pathname.endsWith("checkToken")) return Response.json({ code: 200 });
      if (url.pathname === "/cas/login") {
        if (url.searchParams.get("service") === service) {
          expect(headers.get("Cookie")).toBe("TGC=fixture");
          expect(init.method).toBe("GET");
          if (mode === "new form") return new Response(fields);
          return redirect((mode === "offsite" ? "https://example.invalid/?x=1" : service) + "&ticket=secondary");
        }
        if (init.method === "GET") return new Response(fields);
        if (new URLSearchParams(String(init.body)).get("type") === "UsernamePassword") {
          calls.passwords++;
          if (mode === "sms") return new Response(fields + '<p id="user-object-id">fixture</p><p id="sso-second">true</p>');
        }
        return redirect(cbiz + "?ticket=primary", "TGC=fixture; Path=/cas");
      }
    }
    calls.unexpected.push(url.origin + url.pathname);
    throw new Error("Unexpected upstream request");
  });
  return { calls, jwt };
}

function post(path: string, body: unknown, key: string | undefined = secret, app = worker) {
  return app.request(`/api/login${path}`, { method: "POST", body: JSON.stringify(body) }, { SSO_RESUME_KEY: key });
}
const credentials = { username: account, password: "fixture-password" };

const user = { badge: account, nickname: "Fixture", gender: 3, phone: "" };

it.each(["password", "sms"] as const)("one %s sign-in obtains both sessions and the profile", async mode => {
  const { calls, jwt } = fixtures(mode);
  let response = await post("", credentials);
  if (mode === "sms") {
    expect(response.status).toBe(202);
    expect(calls.secondary).toBe(0);
    const challenge = await response.json<LoginResponse>();
    if (challenge.status !== "sms_required") throw new Error("expected a challenge");
    expect(challenge.sms).toEqual({ phoneHint: expect.any(String), resumeToken: expect.any(String), resumeNonce: expect.any(String), expiresIn: 300 });
    const { resumeToken, resumeNonce } = challenge.sms;
    const noNonce = await post("/sms", { resumeToken, code: "123456" });
    expect(noNonce.status).toBe(401);
    expect(await noNonce.json()).toMatchObject({ status: "failed", reason: "challenge_expired" });
    response = await post("/sms", { resumeToken, resumeNonce, code: "123456" });
  }
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const body = await response.json<LoginResponse>();
  if (body.status !== "signed_in" || body.yanhe2.status !== "signed_in") throw new Error(JSON.stringify(body));
  expect(body.yanhekt).toEqual({ token, user });
  expect(body.yanhe2.session).toEqual({
    account, name: "Fixture Name", expiresAt: expect.any(Number), jwt, userId: 1, tenantId: 21, playSigningPhone: "fixture-phone",
  });
  expect(calls).toEqual({ passwords: 1, sends: mode === "sms" ? 1 : 0, secondary: 5, profile: 1, unexpected: [] });
});

it.each([
  ["new form", "no_session", user],
  ["offsite", "rejected", user],
  ["wrong account", "account_mismatch", user],
  ["other badge", "account_mismatch", { ...user, badge: "other" }],
  ["no badge", "unavailable", undefined],
  ["rejected", "rejected", user],
  ["profile redirect", "rejected", user],
] as const)("keeps Yanhekt signed in on %s", async (mode, yanhe2, profile) => {
  const { calls } = fixtures(mode);
  expect(await (await post("", credentials)).json()).toEqual({ status: "signed_in", yanhekt: { token, user: profile }, yanhe2: { status: yanhe2 } });
  expect(calls.passwords).toBe(1);
  expect(calls.sends).toBe(0);
  expect(calls.unexpected).toEqual([]);
});

it("obtains the Yanhe 2.0 session without SSO_RESUME_KEY", async () => {
  const { jwt } = fixtures("password");
  const body = await (await post("", credentials, "")).json<LoginResponse>();
  expect(body).toMatchObject({ status: "signed_in", yanhe2: { status: "signed_in", session: { account, jwt } } });
});

it("does not contact aita when mounted for Yanhekt alone", async () => {
  const { calls } = fixtures("password");
  const response = await post("", credentials, secret, createApp());
  expect(await response.json()).toEqual({ status: "signed_in", yanhekt: { token, user }, yanhe2: { status: "skipped" } });
  expect(calls.secondary).toBe(0);
  expect(calls.profile).toBe(1);
});

it("answers a malformed request with a reason", async () => {
  const response = await post("", { username: account });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ status: "failed", reason: "bad_request", error: expect.any(String) });
});

it.each(["password", "sms"] as const)("\"Keep me signed in\" returns a sealed sign-in only after a %s sign-in completes", async mode => {
  fixtures(mode);
  let response = await post("", { ...credentials, rememberMe: true });
  if (mode === "sms") {
    const challenge = await response.json<LoginResponse>();
    if (challenge.status !== "sms_required") throw new Error("expected a challenge");
    expect(JSON.stringify(challenge)).not.toContain("rememberedSignIn");
    expect(JSON.stringify(challenge)).not.toContain(credentials.password);
    response = await post("/sms", { resumeToken: challenge.sms.resumeToken, resumeNonce: challenge.sms.resumeNonce, code: "123456" });
  }
  const body = await response.json<LoginResponse>();
  if (body.status !== "signed_in" || !body.rememberedSignIn) throw new Error(JSON.stringify(body));
  expect(body.rememberedSignIn).not.toContain(credentials.password);
  expect(await openRememberedSignIn(secret, body.rememberedSignIn)).toEqual(credentials);
});

it("remembers nothing unless asked, or without a seal key", async () => {
  fixtures("password");
  for (const response of [
    await post("", credentials),
    await post("", { ...credentials, rememberMe: "yes" }),
    await post("", { ...credentials, rememberMe: true }, ""),
  ]) {
    expect(await response.json()).not.toHaveProperty("rememberedSignIn");
  }
});

it("signs in again from the sealed copy alone, handing back a fresh one", async () => {
  const { calls } = fixtures("password");
  const first = await (await post("", { ...credentials, rememberMe: true })).json<LoginResponse>();
  if (first.status !== "signed_in" || !first.rememberedSignIn) throw new Error(JSON.stringify(first));
  const again = await (await post("", { rememberedSignIn: first.rememberedSignIn })).json<LoginResponse>();
  if (again.status !== "signed_in" || !again.rememberedSignIn) throw new Error(JSON.stringify(again));
  expect(again.yanhekt.token).toBe(token);
  expect(again.rememberedSignIn).not.toBe(first.rememberedSignIn);
  expect(await openRememberedSignIn(secret, again.rememberedSignIn)).toEqual(credentials);
  expect(calls.passwords).toBe(2);
});

it("texts no code for a sign-in that asks not to, and texts it in the same flow when asked", async () => {
  const { calls } = fixtures("sms");
  const sealed = await sealRememberedSignIn(secret, credentials.username, credentials.password);
  const deferredTokens: Array<{ resumeToken: string; resumeNonce: string }> = [];
  for (const body of [{ ...credentials, sendSms: false }, { rememberedSignIn: sealed, sendSms: false }]) {
    const response = await post("", body);
    expect(response.status).toBe(202);
    const answer = await response.json<LoginResponse>();
    if (answer.status !== "sms_deferred") throw new Error(JSON.stringify(answer));
    expect(answer.deferred).toEqual({ resumeToken: expect.any(String), resumeNonce: expect.any(String), expiresIn: 300 });
    expect(JSON.stringify(answer)).not.toContain(credentials.password);
    deferredTokens.push(answer.deferred);
  }
  expect(calls).toMatchObject({ passwords: 2, sends: 0, unexpected: [] });

  // A deferred token is not a code step, and a code step is not a deferred token.
  const [, remembered] = deferredTokens;
  const misuse = await post("/sms", { ...remembered, code: "123456" });
  expect(await misuse.json()).toMatchObject({ status: "failed", reason: "challenge_expired" });
  expect(await (await post("/sms/send", { resumeToken: remembered.resumeToken })).json())
    .toMatchObject({ status: "failed", reason: "challenge_expired" });

  // Continue: the code is texted without the password half again.
  const sent = await post("/sms/send", remembered);
  expect(sent.status).toBe(202);
  const challenge = await sent.json<LoginResponse>();
  if (challenge.status !== "sms_required") throw new Error(JSON.stringify(challenge));
  expect(calls).toMatchObject({ passwords: 2, sends: 1 });

  const done = await (await post("/sms", { ...challenge.sms, code: "123456" })).json<LoginResponse>();
  if (done.status !== "signed_in" || !done.rememberedSignIn) throw new Error(JSON.stringify(done));
  expect(await openRememberedSignIn(secret, done.rememberedSignIn)).toEqual(credentials);

  // Default: texted at once, as before.
  expect((await post("", { rememberedSignIn: sealed })).status).toBe(202);
  expect(calls.sends).toBe(2);
});

it("Resend Code texts again in the same flow, and says when CAS kept the earlier code", async () => {
  const { calls } = fixtures("sms");
  const first = await (await post("", credentials)).json<LoginResponse>();
  if (first.status !== "sms_required") throw new Error(JSON.stringify(first));
  expect(calls.sends).toBe(1);

  const resent = await post("/sms/send", first.sms);
  expect(resent.status).toBe(202);
  const again = await resent.json<LoginResponse>();
  if (again.status !== "sms_required") throw new Error(JSON.stringify(again));
  expect(again.sms).toEqual({ phoneHint: first.sms.phoneHint, resumeToken: expect.any(String), resumeNonce: expect.any(String), expiresIn: 300 });
  expect(calls).toMatchObject({ passwords: 1, sends: 2, unexpected: [] });

  // Inside the code's validity CAS sends nothing and says so.
  const upstream = globalThis.fetch;
  vi.stubGlobal("fetch", async (raw: string, init: RequestInit) =>
    raw.endsWith("/sendSmsCode") ? Response.json({ code: 500, message: "验证码在有效期内，请勿重复发送" }) : upstream(raw, init));
  const kept = await (await post("/sms/send", again.sms)).json<LoginResponse>();
  if (kept.status !== "sms_required") throw new Error(JSON.stringify(kept));
  expect(kept.sms.stillValid).toBe(true);

  const done = await (await post("/sms", { ...kept.sms, code: "123456" })).json<LoginResponse>();
  expect(done.status).toBe("signed_in");
});

it.each(["password", "sms"] as const)("sends the page's no-engine risk fields, trusts no device and keeps no cookie (%s)", async mode => {
  fixtures(mode);
  const upstream = globalThis.fetch;
  const seen = { forms: [] as URLSearchParams[], checks: [] as unknown[], paths: [] as string[] };
  vi.stubGlobal("fetch", async (raw: string, init: RequestInit) => {
    const url = new URL(raw);
    seen.paths.push(url.pathname);
    if (url.pathname === "/cas/login" && (init.method ?? "GET") === "GET" && url.searchParams.get("service") !== service) {
      return new Response(fields + '<p id="riskSystemSwitch">USTC</p><p id="targetSystem">sso</p><p id="siteId">sourceId</p>');
    }
    if (url.pathname === "/cas/login" && init.method === "POST") seen.forms.push(new URLSearchParams(String(init.body)));
    if (url.pathname.endsWith("/checkToken")) seen.checks.push(JSON.parse(String(init.body)));
    return upstream(raw, init);
  });

  let body = await (await post("", credentials)).json<LoginResponse>();
  if (body.status === "sms_required") body = await (await post("/sms", { ...body.sms, code: "123456" })).json<LoginResponse>();
  if (body.status !== "signed_in") throw new Error(JSON.stringify(body));

  const open = (value: string | null) => {
    const decipher = createDecipheriv("aes-128-ecb", Buffer.alloc(16), null);
    return Buffer.concat([decipher.update(Buffer.from(value ?? "", "base64")), decipher.final()]).toString("utf8");
  };
  const password = seen.forms[0];
  expect(open(password.get("risk_payload"))).toBe('{"error":true}');
  expect(open(password.get("captcha_payload"))).toBe("{}");
  expect([password.get("targetSystem"), password.get("siteId"), password.get("riskEngine")]).toEqual(["sso", "sourceId", "true"]);
  expect(seen.paths.some(path => path.startsWith("/ustc-rba-front"))).toBe(false);
  expect(body).not.toHaveProperty("deviceKeepsake");
  if (mode === "sms") {
    expect(seen.checks).toEqual([expect.objectContaining({ trustDevice: false })]);
    expect(seen.forms.at(-1)?.get("trustDevice")).toBe("false");
  }
});

it("answers sms_deferred as a failure without a seal key", async () => {
  const { calls } = fixtures("sms");
  const response = await post("", { ...credentials, sendSms: false }, "");
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ status: "failed", reason: "sms_deferred", error: expect.any(String) });
  expect(calls.sends).toBe(0);
});

it("refuses a sealed copy it cannot open, without contacting CAS", async () => {
  const { calls } = fixtures("password");
  const first = await (await post("", { ...credentials, rememberMe: true })).json<LoginResponse>();
  if (first.status !== "signed_in" || !first.rememberedSignIn) throw new Error(JSON.stringify(first));
  for (const [blob, key] of [[first.rememberedSignIn, "rotated-key"], ["rs1.forged", secret]] as const) {
    const response = await post("", { rememberedSignIn: blob }, key);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ status: "failed", reason: "remembered_sign_in_expired" });
  }
  expect(calls.passwords).toBe(1);
});
