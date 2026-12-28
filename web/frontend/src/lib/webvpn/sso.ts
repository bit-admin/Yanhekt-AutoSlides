/**
 * The campus session WebVPN's own sign-in leaves inside WebVPN, used to sign in
 * here without a password or a texted code. WebVPN keeps every site's cookies on
 * its server and adds them to the page's requests, so asking is all it takes.
 *
 * - Yanhekt: CAS gives a ticket, which only our Worker can spend (WebVPN refuses
 *   Yanhekt's host). By default CAS sends it there in a redirect the page cannot
 *   see; `method=POST` makes it answer with a form that holds it instead.
 * - Yanhe 2.0: its whole sign-in runs inside WebVPN; the JWT is then in aita's
 *   own `_token` cookie.
 *
 * Read aita's cookies here and nothing else: the campus session itself is never
 * read, sent or stored.
 */
import { CAS_TICKET_RE, type WebvpnLoginResponse } from "../../../../shared/webvpnLogin";
import { AITA, WEBVPN, webvpnAddress } from "./address";
import { isWebvpnLogin } from "./media";

const TICKET_URL = `https://sso.bit.edu.cn/cas/login?service=${encodeURIComponent("https://cbiz.yanhekt.cn/v1/cas/callback")}&method=POST`;
const FORWARD = encodeURIComponent("https://aita.yanhekt.cn/course");
/** Most answers take well under a second; aita's last step and our Worker take several. */
const QUICK_MS = 8_000;
const SLOW_MS = 15_000;

/**
 * WebVPN now and then never answers a request, though the server did. So each
 * one has a limit, body included, that does not count on the abort being heard.
 */
async function within<T>(limitMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const control = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("No answer in time"));
      control.abort();
    }, limitMs);
  });
  try {
    return await Promise.race([run(control.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

interface Answer {
  response: Response;
  text: string;
}

/** GET with its whole body, asked once more when nothing comes back. */
async function ask(url: string, limitMs = QUICK_MS): Promise<Answer> {
  const once = () => within(limitMs, async (signal) => {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store", signal });
    return { response, text: await response.text() };
  });
  return once().catch(once);
}

/** A Yanhekt ticket, or null when CAS shows its form: there is no session to reuse. Rejects when nothing usable answers. */
export async function yanhektTicket(): Promise<string | null> {
  const { response, text } = await ask(await webvpnAddress(TICKET_URL));
  if (isWebvpnLogin(response)) return null;
  if (!response.ok) throw new Error(`CAS answered ${response.status}`);
  const field = /<input\b[^>]*\bname=["']ticket["'][^>]*>/i.exec(text)?.[0] ?? "";
  const ticket = /\bvalue=["']([^"']+)["']/i.exec(field)?.[1] ?? "";
  return CAS_TICKET_RE.test(ticket) ? ticket : null;
}

/** The JWT in the cookies WebVPN holds for aita. */
export function jwtInCookies(cookies: string): string | null {
  // Split before decoding: the decoded value has semicolons of its own.
  const cookie = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith("_token="));
  if (!cookie) return null;
  let value = cookie;
  try {
    value = decodeURIComponent(cookie);
  } catch { /* not encoded */ }
  return /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(value)?.[0] ?? null;
}

/** Sign in to Yanhe 2.0 inside WebVPN; its JWT, or null when that did not work. */
export async function yanhe2Jwt(): Promise<string | null> {
  try {
    const casapi = `${AITA}/casapi/index.php`;
    // The first request starts aita's own session, which the second one needs.
    const { response: start } = await ask(`${casapi}?r=auth/login&auType=&tenant_code=21&forward=${FORWARD}`);
    if (isWebvpnLogin(start)) return null;
    const { response: end } = await ask(`${casapi}?forward=${FORWARD}&r=auth/login&auType=cas&tenant_code=21`, SLOW_MS);
    // Anywhere but aita is CAS's form: an older cookie may still be there, and is not this sign-in's.
    // WebVPN's script may give an answer's address in either form.
    if (!end.ok || ![`${AITA}/`, "https://aita.yanhekt.cn/"].some((root) => end.url.startsWith(root))) return null;
    const cookies = await ask(`${WEBVPN}/wengine-vpn/cookie?method=get&host=aita.yanhekt.cn&scheme=https&path=/course&vpn_timestamp=${Date.now()}`);
    return cookies.response.ok ? jwtInCookies(cookies.text) : null;
  } catch {
    return null;
  }
}

export type TicketExchange =
  | { kind: "token"; token: string }
  | { kind: "rate_limited"; retryAfter: string | null }
  /** Nothing came back. The ticket may be spent: try again with a new one. */
  | { kind: "no_answer" }
  | { kind: "failed" };

/** Have our Worker trade the ticket for the Yanhekt token. */
export async function spendTicket(ticket: string): Promise<TicketExchange> {
  try {
    return await within(SLOW_MS, async (signal): Promise<TicketExchange> => {
      const response = await fetch("/api/login/webvpn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket }),
        signal,
      });
      if (response.status === 429) return { kind: "rate_limited", retryAfter: response.headers.get("Retry-After") };
      const text = await response.text();
      try {
        const answer = JSON.parse(text) as WebvpnLoginResponse;
        return answer.status === "ok" ? { kind: "token", token: answer.token } : { kind: "failed" };
      } catch {
        return { kind: "failed" };
      }
    });
  } catch {
    return { kind: "no_answer" };
  }
}
