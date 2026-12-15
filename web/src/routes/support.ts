/**
 * Contact Support: a message from a signed-in user, sent to the team by email.
 *
 *   GET  /api/support/identity   who a message would come from
 *   POST /api/support            send one (body: SupportRequest, ../../shared/support.ts)
 *
 * Both take the Yanhekt token as `Authorization: Bearer` and look its account
 * up on Yanhekt themselves, so the name, the badge and the reply address never
 * come from the request. Nothing is stored and no cookie is set: the token is
 * used for this one check, then dropped.
 *
 * The email goes out through the `SUPPORT_MAIL` send_email binding, from
 * `<badge>@SUPPORT_FROM_DOMAIN` to `SUPPORT_TO`, Reply-To `<badge>@` the
 * school's mail domain (../lib/supportMail.ts). Any of the three unset → 503.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { BODY_LIMITS, readRequestLimited, tooLarge } from "../lib/body";
import { UPSTREAM_TIMEOUTS_MS } from "../lib/upstream";
import { LOGIN_TOKEN_RE, checkAccount, type AccountCheck } from "../lib/yanhekt";
import { composeSupportMail, displayName, newReference } from "../lib/supportMail";
import {
  campusAddress,
  checkSupportRequest,
  type SupportError,
  type SupportIdentity,
  type SupportSent,
} from "../../shared/support";

export const supportRouter = new Hono<{ Bindings: Env }>();

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const ADDRESS_RE = /^[^\s@<>"]+@[^\s@<>"]+$/;

function fail(error: SupportError, status: number, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ error, ...extra }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function ok(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** The binding and both addresses, or null when this deployment has no mail service set up. */
function mailSetup(env: Env): { mail: SendEmail; to: string; fromDomain: string } | null {
  const to = env.SUPPORT_TO?.trim();
  const fromDomain = env.SUPPORT_FROM_DOMAIN?.trim();
  if (!env.SUPPORT_MAIL || !to || !fromDomain) return null;
  if (!ADDRESS_RE.test(to) || !DOMAIN_RE.test(fromDomain)) return null;
  return { mail: env.SUPPORT_MAIL, to, fromDomain };
}

/** The Bearer, when it has a Yanhekt token's shape. */
function bearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return LOGIN_TOKEN_RE.test(token) ? token : null;
}

function lookUp(token: string, caller: AbortSignal): Promise<AccountCheck> {
  return checkAccount(token, { caller, timeoutMs: UPSTREAM_TIMEOUTS_MS.yanhekt });
}

/** A refusal for an account check that did not find an account, or null. */
function accountRefusal(check: AccountCheck): Response | null {
  if (check.kind === "refused") return fail("bad-token", 401);
  if (check.kind === "unreachable") return fail("upstream-unavailable", 502);
  if (!campusAddress(check.badge)) return fail("unsupported-account", 403);
  return null;
}

supportRouter.get("/identity", async (c) => {
  if (!mailSetup(c.env)) return fail("unavailable", 503);
  const token = bearerToken(c.req.raw);
  if (!token) return fail("bad-token", 401);
  const check = await lookUp(token, c.req.raw.signal);
  const refused = accountRefusal(check);
  if (refused || check.kind !== "account") return refused ?? fail("bad-token", 401);
  const identity: SupportIdentity = {
    name: displayName(check.nickname),
    badge: check.badge,
    replyTo: campusAddress(check.badge)!,
  };
  return ok(identity);
});

supportRouter.post("/", async (c) => {
  const setup = mailSetup(c.env);
  if (!setup) return fail("unavailable", 503);
  const token = bearerToken(c.req.raw);
  if (!token) return fail("bad-token", 401);

  // The body before the account: a malformed request costs no Yanhekt call.
  const raw = await readRequestLimited(c.req.raw, BODY_LIMITS.support);
  if (raw === null) return tooLarge(BODY_LIMITS.support);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return fail("bad-request", 400, { field: "body" });
  }
  const checked = checkSupportRequest(parsed);
  if (!checked.ok) return fail("bad-request", 400, { field: checked.field });

  const check = await lookUp(token, c.req.raw.signal);
  const refused = accountRefusal(check);
  if (refused || check.kind !== "account") return refused ?? fail("bad-token", 401);

  const reference = newReference();
  const message = composeSupportMail({
    request: checked.request,
    badge: check.badge,
    name: check.nickname,
    reference,
    sentAt: new Date(),
    to: setup.to,
    fromDomain: setup.fromDomain,
  });
  if (!message) return fail("unsupported-account", 403);

  try {
    await setup.mail.send(message);
  } catch (err) {
    // The service's code only (E_…): never the message or the addresses.
    const code = err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "unknown";
    console.error("[support] send failed", code);
    return fail("send-failed", 502);
  }
  const sent: SupportSent = { reference };
  return ok(sent);
});

function notAllowed(allow: string): Response {
  return new Response(JSON.stringify({ error: "method-not-allowed" }), {
    status: 405,
    headers: { "Content-Type": "application/json", Allow: allow },
  });
}

supportRouter.all("/identity", () => notAllowed("GET"));
supportRouter.all("/", () => notAllowed("POST"));
supportRouter.all("*", () =>
  new Response(JSON.stringify({ error: "not-found" }), {
    status: 404,
    headers: { "Content-Type": "application/json" },
  }),
);
