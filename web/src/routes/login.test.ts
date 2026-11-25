import { afterEach, expect, it, vi } from "vitest";
import worker from "../index";
import { createApp } from "../app";
import { openYanhe2Session } from "../lib/yanhe2Session";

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
function fixtures(mode: "password" | "sms" | "new form" | "offsite" | "wrong account" | "other badge" | "rejected" | "profile redirect") {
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
        return Response.json({ code: mode === "rejected" ? 403 : 200, params: { id: 1, tenant_id: 21 } });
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
      return Response.json({ code: 0, data: { badge: mode === "other badge" ? "other" : account } });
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

it.each(["password", "sms"] as const)("one %s sign-in obtains both sessions", async mode => {
  const { calls, jwt } = fixtures(mode);
  let response = await post("", credentials);
  if (mode === "sms") {
    expect(response.status).toBe(202);
    expect(calls.secondary).toBe(0);
    const { resumeToken, resumeNonce } = await response.json<{ resumeToken: string; resumeNonce: string }>();
    expect((await post("/sms", { resumeToken, code: "123456" })).status).toBe(401);
    response = await post("/sms", { resumeToken, resumeNonce, code: "123456" });
  }
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const body = await response.json<{ token: string; deviceKeepsake?: string; yanhe2Session: { ticket: string } }>();
  expect(body.token).toBe(token);
  expect(body.deviceKeepsake).toBeUndefined(); // no durable aita cookie included
  expect(JSON.stringify(body)).not.toContain(jwt);
  expect(await openYanhe2Session(secret, body.yanhe2Session.ticket, account)).toBe(jwt);
  expect(calls).toEqual({ passwords: 1, sends: mode === "sms" ? 1 : 0, secondary: 5, profile: 1, unexpected: [] });
});

it.each(["new form", "offsite", "wrong account", "other badge", "rejected", "profile redirect"] as const)("keeps Yanhekt signed in on %s", async mode => {
  const { calls } = fixtures(mode);
  expect(await (await post("", credentials)).json()).toEqual({ success: true, token });
  expect(calls.passwords).toBe(1);
  expect(calls.sends).toBe(0);
  expect(calls.unexpected).toEqual([]);
});

it("does not contact aita without a seal key or when mounted for Yanhekt alone", async () => {
  const { calls } = fixtures("password");
  for (const response of [await post("", credentials, ""), await post("", credentials, secret, createApp())]) {
    expect(await response.json()).toEqual({ success: true, token });
  }
  expect(calls.secondary).toBe(0);
  expect(calls.profile).toBe(0);
});
