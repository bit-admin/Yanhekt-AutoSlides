/**
 * Password login, in one or two requests.
 *
 *   POST /login      { username, password, deviceKeepsake? }
 *     → 200 { status: "signed_in", yanhekt: { token, user? }, yanhe2, deviceKeepsake? }
 *     → 202 { status: "sms_required", sms: { phoneHint, resumeToken, resumeNonce, expiresIn } }
 *     → 400/401 { status: "failed", reason, error }
 *
 *   POST /login/sms  { resumeToken, resumeNonce, code }
 *     → 200 signed_in, or 400/401 failed, as above
 *
 * The body types are `LoginResponse` in ../../shared/login.
 *
 * The CAS protocol lives in ../lib/campusSso. The reason login is split in two
 * is that campus SSO frequently demands an SMS code, and a Worker cannot hold a
 * half-finished flow open while the user reads a text. Instead the flow's state
 * comes back to the browser sealed (../lib/resumeSeal) and is posted in again
 * with the code. The browser can never do these hops itself: sso.bit.edu.cn
 * sends no CORS headers, which is why password login is proxied at all.
 *
 * Without SSO_RESUME_KEY there is nothing to seal with, so a second-factor page
 * degrades to the same "sign in with token" error as before this existed —
 * a deployment that never sets the secret keeps working, minus SMS.
 */
import { Hono, type Context } from "hono";
import type { Env } from "../env";
import {
  CasSignInError,
  finishSecondFactor,
  startPasswordSignIn,
  type DurableCookie,
  type SecondFactorContext,
} from "../lib/campusSso";
import {
  KEEPSAKE_TTL_SECONDS,
  RESUME_TTL_SECONDS,
  Sealer,
  randomNonce,
} from "../lib/resumeSeal";
import { BODY_LIMITS, readRequestLimited } from "../lib/body";
import type { LoginResponse, SignInReason } from "../../shared/login";

type LoginEnv = { Bindings: Env };

export function createLoginRouter(combinedSso: boolean) {
  const router = new Hono<LoginEnv>();
  router.post("/login", c => passwordLogin(c, combinedSso));
  router.post("/login/sms", c => smsLogin(c, combinedSso));
  return router;
}

interface LoginBody {
  username?: unknown;
  password?: unknown;
  deviceKeepsake?: unknown;
}

interface SmsBody {
  resumeToken?: unknown;
  resumeNonce?: unknown;
  code?: unknown;
}

async function passwordLogin(c: Context<LoginEnv>, combinedSso: boolean) {
  c.header("Cache-Control", "no-store");
  const body = await readJsonBody<LoginBody>(c.req.raw);
  if (!body) return c.json(failed("bad_request", "Invalid JSON body"), 400);

  const { username, password } = body;
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return c.json(failed("bad_request", "username and password are required"), 400);
  }

  const sealer = await Sealer.from(c.env.SSO_RESUME_KEY);
  const trustedCookies = await openKeepsake(sealer, body.deviceKeepsake);

  try {
    const outcome = await startPasswordSignIn(username, password, trustedCookies, combinedSso ? c.env.SSO_RESUME_KEY : undefined);

    if (outcome.kind === "token") return c.json(await signedIn(sealer, outcome));

    // The credentials were fine and the code was sent, but with no secret bound
    // there is nothing to seal the flow with, so it cannot be resumed. Distinct
    // from `unsupported_page` (which means CAS served something we could not
    // parse): this one is a deployment gap, and only the operator can fix it.
    if (!sealer) {
      console.warn(
        "SSO_RESUME_KEY is not bound: an SMS second factor was reached but cannot be completed. " +
          "Set it with `wrangler secret put SSO_RESUME_KEY`, or add it to .dev.vars for local dev.",
      );
      return c.json(failed("sms_unavailable", SMS_UNAVAILABLE), 401);
    }

    // 202: the credentials were accepted, but the sign-in is not done yet.
    const resumeNonce = randomNonce();
    const challenge: LoginResponse = {
      status: "sms_required",
      sms: {
        phoneHint: outcome.phoneHint,
        resumeToken: await sealer.seal(outcome.context, RESUME_TTL_SECONDS, resumeNonce),
        resumeNonce,
        expiresIn: RESUME_TTL_SECONDS,
      },
    };
    return c.json(challenge, 202);
  } catch (error) {
    return c.json(failureBody(error), 401);
  }
}

async function smsLogin(c: Context<LoginEnv>, combinedSso: boolean) {
  c.header("Cache-Control", "no-store");
  const body = await readJsonBody<SmsBody>(c.req.raw);
  if (!body) return c.json(failed("bad_request", "Invalid JSON body"), 400);

  const { resumeToken, resumeNonce, code } = body;
  if (typeof resumeToken !== "string" || typeof code !== "string" || !resumeToken || !code) {
    return c.json(failed("bad_request", "resumeToken and code are required"), 400);
  }
  if (!/^\d{4,8}$/.test(code)) {
    return c.json(failed("code_rejected", "Enter the code from the message."), 401);
  }

  const sealer = await Sealer.from(c.env.SSO_RESUME_KEY);
  if (!sealer) return c.json(failed("sms_unavailable", SMS_UNAVAILABLE), 401);

  // One answer for expired, tampered, replayed-with-the-wrong-nonce, and
  // sealed-under-a-rotated-key: none of them can be distinguished by a client,
  // and all of them require starting over.
  const context = typeof resumeNonce === "string" && resumeNonce
    ? await sealer.open<SecondFactorContext>(resumeToken, resumeNonce)
    : null;
  if (!context) {
    return c.json(failed("challenge_expired", "This verification request has expired. Please sign in again."), 401);
  }

  try {
    const outcome = await finishSecondFactor(context, code, combinedSso ? c.env.SSO_RESUME_KEY : undefined);
    return c.json(await signedIn(sealer, outcome));
  } catch (error) {
    return c.json(failureBody(error), 401);
  }
}

async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    // Bounded: a sign-in body is a few fields; anything larger is not one.
    const bytes = await readRequestLimited(request, BODY_LIMITS.login);
    if (bytes === null) return null;
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

/** Unseal a remembered-device blob, ignoring anything that no longer opens. */
async function openKeepsake(
  sealer: Sealer | null,
  keepsake: unknown,
): Promise<DurableCookie[]> {
  if (!sealer || typeof keepsake !== "string" || !keepsake) return [];
  return (await sealer.open<DurableCookie[]>(keepsake)) ?? [];
}

/**
 * Seal the remembered-device cookies for the browser to hold. Undefined when
 * there is nothing to remember, so the client keeps whatever it already has
 * rather than overwriting it with an empty one.
 */
async function sealKeepsake(
  sealer: Sealer | null,
  cookies: DurableCookie[],
): Promise<string | undefined> {
  if (!sealer || cookies.length === 0) return undefined;
  return sealer.seal(cookies, KEEPSAKE_TTL_SECONDS);
}

const SMS_UNAVAILABLE = "Verification by SMS is unavailable here. Please sign in with token instead.";

function failed(reason: SignInReason, error: string): LoginResponse {
  return { status: "failed", reason, error };
}

async function signedIn(
  sealer: Sealer | null,
  outcome: Awaited<ReturnType<typeof finishSecondFactor>>,
): Promise<LoginResponse> {
  return {
    status: "signed_in",
    yanhekt: { token: outcome.token, user: outcome.user },
    yanhe2: outcome.yanhe2,
    deviceKeepsake: await sealKeepsake(sealer, outcome.durableCookies),
  };
}

function failureBody(error: unknown): LoginResponse {
  if (error instanceof CasSignInError) return failed(error.reason, error.message);
  // Deliberately not the raw error: a fetch failure can carry request detail,
  // and this string goes to the client.
  return failed("network", "Network error or server exception. If this persists, please sign in with token.");
}
