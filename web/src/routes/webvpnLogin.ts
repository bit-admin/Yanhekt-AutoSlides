/**
 * Sign-in from the visitor's campus session inside the school WebVPN.
 *
 * There the browser can ask CAS for a Yanhekt ticket but cannot spend it:
 * WebVPN refuses the host the ticket belongs to. So it sends the ticket here,
 * and this Worker trades it for the Yanhekt token, as the last step of a
 * password sign-in does. Whose token it is gets checked by the browser's own
 * `/v1/user` read, as for a pasted one. Neither value is logged or kept.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { readRequestLimited } from "../lib/body";
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream, isUpstreamFailure } from "../lib/upstream";
import { LOGIN_TOKEN_RE } from "../lib/yanhekt";
import { CAS_TICKET_RE, type WebvpnLoginResponse } from "../../shared/webvpnLogin";

/** Yanhekt's CAS service: the address the ticket was made for. */
const CALLBACK = "https://cbiz.yanhekt.cn/v1/cas/callback";
/** A ticket and its JSON around it. */
const MAX_BODY = 1024;

const HEADERS = {
  Accept: "text/html,application/xhtml+xml",
  Referer: "https://sso.bit.edu.cn/",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
};

async function readTicket(request: Request): Promise<string | null> {
  const bytes = await readRequestLimited(request, MAX_BODY);
  if (!bytes) return null;
  try {
    const ticket = (JSON.parse(new TextDecoder().decode(bytes)) as { ticket?: unknown } | null)?.ticket;
    return typeof ticket === "string" && CAS_TICKET_RE.test(ticket) ? ticket : null;
  } catch {
    return null;
  }
}

/** The token in the callback's redirect, or null when Yanhekt did not take the ticket. */
function tokenIn(location: string | null): string | null {
  if (!location) return null;
  try {
    const token = new URL(location, CALLBACK).searchParams.get("token");
    return token && LOGIN_TOKEN_RE.test(token) ? token : null;
  } catch {
    return null;
  }
}

export const webvpnLoginRouter = new Hono<{ Bindings: Env }>();

webvpnLoginRouter.post("/", async (c) => {
  const answer = (body: WebvpnLoginResponse, status: 200 | 400 | 401 | 502) =>
    c.json(body, status, { "Cache-Control": "no-store" });

  const ticket = await readTicket(c.req.raw);
  if (!ticket) return answer({ status: "failed", reason: "bad_request" }, 400);

  const response = await fetchUpstream(
    (signal) => fetch(`${CALLBACK}?ticket=${encodeURIComponent(ticket)}`, { headers: HEADERS, redirect: "manual", signal }),
    { caller: c.req.raw.signal, timeoutMs: UPSTREAM_TIMEOUTS_MS.yanhekt },
  );
  if (isUpstreamFailure(response) || response.status >= 500) {
    await response.body?.cancel();
    return answer({ status: "failed", reason: "unavailable" }, 502);
  }
  await response.body?.cancel();
  const token = tokenIn(response.headers.get("Location"));
  return token ? answer({ status: "ok", token }, 200) : answer({ status: "failed", reason: "ticket_refused" }, 401);
});
webvpnLoginRouter.all("/", (c) => c.json({ success: false, error: "Method not allowed" }, 405, { Allow: "POST" }));
