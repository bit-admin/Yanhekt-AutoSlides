/**
 * Yanhe 2.0 (aita.yanhekt.cn) API client. The transport is a fetch to this
 * site's Worker proxy (/api/yanhe2/*), which forwards the JWT to aita; the
 * paths it may reach are the table in the Worker's `lib/yanhe2Endpoints.ts`.
 * Answers are judged like the desktop app's (`yanhe2Http.ts`): a 401/403 is a
 * refused session, anything else that is not JSON is a failure.
 *
 * Bodies carry names and phone numbers: parse them into the fields a caller
 * needs and never log them.
 */
import {
  buildYanhe2Session,
  decodeYanhe2Claims,
  parseInfoSimple,
  type Yanhe2Profile,
  type Yanhe2Session,
} from "../../../shared/yanhe2Session";

const PROXY_BASE = "/api/yanhe2";

export type Yanhe2Fetched<T> =
  | { kind: "ok"; data: T }
  /** 401/403: aita does not accept the session (or the proxy refused its shape). */
  | { kind: "rejected" }
  /** No answer: offline, or the Worker could not reach aita. */
  | { kind: "network" }
  | { kind: "failed" };

async function getYanhe2(jwt: string, path: string, params: Record<string, string> = {}): Promise<Yanhe2Fetched<unknown>> {
  const query = new URLSearchParams(params).toString();
  let response: Response;
  try {
    response = await fetch(`${PROXY_BASE}${path}${query ? `?${query}` : ""}`, {
      headers: { Authorization: `Bearer ${jwt}`, Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    return { kind: "network" };
  }
  if (response.status === 401 || response.status === 403) return { kind: "rejected" };
  if (response.status === 502 || response.status === 504) return { kind: "network" };
  if (!response.ok) return { kind: "failed" };
  try {
    const data: unknown = await response.json();
    return data && typeof data === "object" ? { kind: "ok", data } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

/** infosimple: whether aita accepts the session, and the ids later requests need. */
export async function getYanhe2Profile(jwt: string): Promise<Yanhe2Fetched<Yanhe2Profile>> {
  const result = await getYanhe2(jwt, "/userapi/v1/infosimple");
  if (result.kind !== "ok") return result;
  const profile = parseInfoSimple(result.data);
  // A 200 whose envelope says no is a refusal too.
  return profile ? { kind: "ok", data: profile } : { kind: "rejected" };
}

export type Yanhe2Verification =
  | { status: "verified"; session: Yanhe2Session }
  /** Not a JWT, or one without an account and expiry. */
  | { status: "unreadable" }
  | { status: "expired" }
  | { status: "rejected" }
  /** aita accepted it, but for another account than the Yanhekt sign-in. */
  | { status: "account_mismatch" }
  /** aita could not be asked, or answered with an error: nothing is known. */
  | { status: "unavailable" };

/**
 * Check a Yanhe 2.0 JWT with infosimple, for the Yanhekt account `badge`.
 * The JWT's `account` must be that badge, as in the campus sign-in.
 */
export async function verifyYanhe2(jwt: string, badge: Promise<string>, now = Date.now()): Promise<Yanhe2Verification> {
  const claims = decodeYanhe2Claims(jwt);
  if (!claims) return { status: "unreadable" };
  if (claims.expiresAt <= now) return { status: "expired" };
  const [profile, account] = await Promise.all([getYanhe2Profile(jwt), badge]);
  if (profile.kind === "network" || profile.kind === "failed") return { status: "unavailable" };
  if (profile.kind === "rejected") return { status: "rejected" };
  if (!account || claims.account !== account) return { status: "account_mismatch" };
  const session = buildYanhe2Session(jwt, claims.account, claims.expiresAt, profile.data);
  return session ? { status: "verified", session } : { status: "expired" };
}
