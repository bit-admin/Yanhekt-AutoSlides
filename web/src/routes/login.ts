/**
 * Password login, in one or two requests.
 *
 *   POST /login      { username, password, rememberMe?, sendSms? }
 *                    or { rememberedSignIn, sendSms? } (Keep Me Signed In)
 *     → 200 { status: "signed_in", yanhekt: { token, user? }, yanhe2, rememberedSignIn? }
 *     → 202 { status: "sms_required", sms: { phoneHint, resumeToken, resumeNonce, expiresIn } }
 *     → 400/401 { status: "failed", reason, error }
 *       `sendSms: false` (a renewal the user is not watching) answers a second
 *       factor before any code is texted:
 *     → 202 { status: "sms_deferred", deferred: { resumeToken, resumeNonce, expiresIn } }
 *       (without SSO_RESUME_KEY: 401 failed, reason `sms_deferred`)
 *
 *   POST /login/sms/send  { resumeToken, resumeNonce }
 *     An `sms_deferred` token: text its first code. An `sms_required` token
 *     (Resend Code): text it again; `sms.stillValid` when CAS sent nothing
 *     because the earlier code is still valid.
 *     → 202 sms_required, as above, with a fresh token for the same CAS flow
 *     → 401 failed (`challenge_expired` when the token or the CAS flow is gone)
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
  resendCode,
  sendDeferredCode,
  startPasswordSignIn,
  type DeferredSecondFactor,
  type SecondFactorContext,
} from "../lib/campusSso";
import {
  RESUME_TTL_SECONDS,
  Sealer,
  randomNonce,
} from "../lib/resumeSeal";
import { BODY_LIMITS, readRequestLimited } from "../lib/body";
import { openRememberedSignIn, sealRememberedSignIn } from "../lib/rememberedSignIn";
import type { LoginResponse, SignInReason } from "../../shared/login";

type LoginEnv = { Bindings: Env };

export function createLoginRouter(combinedSso: boolean) {
  const router = new Hono<LoginEnv>();
  router.post("/login", c => passwordLogin(c, combinedSso));
  router.post("/login/sms", c => smsLogin(c, combinedSso));
  router.post("/login/sms/send", c => sendDeferredSms(c));
  return router;
}

interface LoginBody {
  username?: unknown;
  password?: unknown;
  /** "Keep me signed in": answer a completed sign-in with `rememberedSignIn`. */
  rememberMe?: unknown;
  /** In place of username + password: a sealed sign-in this Worker issued. */
  rememberedSignIn?: unknown;
  /** `false`: stop at a second factor (`sms_deferred`) rather than text a code. */
  sendSms?: unknown;
}

/**
 * What the 202's resume token seals. The remembered sign-in is sealed again
 * on its own key before it goes in, so the password never sits in the resume
 * state in clear even inside the seal, and it is handed out only once the SMS
 * code completes the sign-in.
 */
interface ResumeState extends SecondFactorContext {
  stage?: undefined;
  rememberedSignIn?: string;
  /** Masked phone, so Resend Code can answer with it again. */
  phoneHint?: string;
}

/**
 * What the `sms_deferred` token seals: the CAS flow stopped at the second
 * factor before a code was texted, so `/login/sms/send` can text it later
 * without the password half again. Same key and lifetime as the resume
 * token; `stage` keeps either from being used as the other.
 */
interface DeferredState extends DeferredSecondFactor {
  stage: "deferred";
  rememberedSignIn?: string;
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

  let { username, password } = body;
  let rememberMe = body.rememberMe === true;
  // Keep Me Signed In: the same sign-in, with the credentials opened here from
  // the sealed copy. The browser never holds them in clear. A completed sign-in
  // hands back a fresh copy, so each use restarts its 30 days.
  if (username === undefined && password === undefined && typeof body.rememberedSignIn === "string") {
    const remembered = await openRememberedSignIn(c.env.SSO_RESUME_KEY, body.rememberedSignIn);
    if (!remembered) {
      return c.json(failed("remembered_sign_in_expired", "Your saved sign-in has expired. Please sign in again."), 401);
    }
    ({ username, password } = remembered);
    rememberMe = true;
  }
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return c.json(failed("bad_request", "username and password are required"), 400);
  }

  const sealer = await Sealer.from(c.env.SSO_RESUME_KEY);
  const rememberedSignIn = rememberMe
    ? await sealRememberedSignIn(c.env.SSO_RESUME_KEY, username, password)
    : undefined;

  try {
    const outcome = await startPasswordSignIn(username, password, combinedSso, body.sendSms !== false);

    if (outcome.kind === "token") return c.json(signedIn(outcome, rememberedSignIn));

    // `sendSms: false` and CAS wants a code: nothing was texted. The flow comes
    // back sealed so the user's later Continue only has to text the code.
    if (outcome.kind === "second_factor_deferred") {
      if (!sealer) return c.json(failed("sms_deferred", SMS_DEFERRED), 401);
      const resumeNonce = randomNonce();
      const deferred: LoginResponse = {
        status: "sms_deferred",
        deferred: {
          resumeToken: await sealer.seal<DeferredState>(
            { stage: "deferred", ...outcome.deferred, rememberedSignIn },
            RESUME_TTL_SECONDS,
            resumeNonce,
          ),
          resumeNonce,
          expiresIn: RESUME_TTL_SECONDS,
        },
      };
      return c.json(deferred, 202);
    }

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
    return c.json(await smsChallenge(sealer, outcome, rememberedSignIn), 202);
  } catch (error) {
    return c.json(failureBody(error), 401);
  }
}

async function smsChallenge(
  sealer: Sealer,
  outcome: { context: SecondFactorContext; phoneHint: string; stillValid?: boolean },
  rememberedSignIn: string | undefined,
): Promise<LoginResponse> {
  const resumeNonce = randomNonce();
  const { phoneHint } = outcome;
  return {
    status: "sms_required",
    sms: {
      phoneHint,
      resumeToken: await sealer.seal<ResumeState>({ ...outcome.context, rememberedSignIn, phoneHint }, RESUME_TTL_SECONDS, resumeNonce),
      resumeNonce,
      expiresIn: RESUME_TTL_SECONDS,
      ...(outcome.stillValid && { stillValid: true }),
    },
  };
}

/**
 * Text the code in a sealed CAS flow: the first one of an `sms_deferred`
 * sign-in, or again for the code step's Resend Code.
 */
async function sendDeferredSms(c: Context<LoginEnv>) {
  c.header("Cache-Control", "no-store");
  const body = await readJsonBody<{ resumeToken?: unknown; resumeNonce?: unknown }>(c.req.raw);
  if (!body) return c.json(failed("bad_request", "Invalid JSON body"), 400);
  const { resumeToken, resumeNonce } = body;
  if (typeof resumeToken !== "string" || !resumeToken) {
    return c.json(failed("bad_request", "resumeToken is required"), 400);
  }
  const sealer = await Sealer.from(c.env.SSO_RESUME_KEY);
  if (!sealer) return c.json(failed("sms_unavailable", SMS_UNAVAILABLE), 401);
  const state = typeof resumeNonce === "string" && resumeNonce
    ? await sealer.open<DeferredState | ResumeState>(resumeToken, resumeNonce)
    : null;
  if (!state) return c.json(failed("challenge_expired", DEFERRED_EXPIRED), 401);
  try {
    if (state.stage === "deferred") {
      const { stage: _stage, rememberedSignIn, ...deferred } = state;
      const outcome = await sendDeferredCode(deferred);
      return c.json(await smsChallenge(sealer, outcome, rememberedSignIn), 202);
    }
    const { stage: _stage, rememberedSignIn, phoneHint = "", ...flow } = state;
    const resent = await resendCode(flow);
    return c.json(await smsChallenge(sealer, { ...resent, phoneHint }, rememberedSignIn), 202);
  } catch (error) {
    // CAS may have closed the flow: one answer, and the client signs in again.
    if (error instanceof CasSignInError && error.reason !== "sms_send_failed") {
      return c.json(failed("challenge_expired", DEFERRED_EXPIRED), 401);
    }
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
    ? await sealer.open<ResumeState | DeferredState>(resumeToken, resumeNonce)
    : null;
  if (!context || context.stage === "deferred") {
    return c.json(failed("challenge_expired", "This verification request has expired. Please sign in again."), 401);
  }

  try {
    const { rememberedSignIn, stage: _stage, phoneHint: _phoneHint, ...flow } = context as ResumeState;
    const outcome = await finishSecondFactor(flow, code, combinedSso);
    return c.json(signedIn(outcome, rememberedSignIn));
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

const SMS_DEFERRED = "A code texted to your phone is needed to finish this sign-in.";
const DEFERRED_EXPIRED = "This sign-in has expired. Please start it again.";
const SMS_UNAVAILABLE = "Verification by SMS is unavailable here. Please sign in with token instead.";

function failed(reason: SignInReason, error: string): LoginResponse {
  return { status: "failed", reason, error };
}

function signedIn(
  outcome: Awaited<ReturnType<typeof finishSecondFactor>>,
  rememberedSignIn: string | undefined,
): LoginResponse {
  return {
    status: "signed_in",
    yanhekt: { token: outcome.token, user: outcome.user },
    yanhe2: outcome.yanhe2,
    rememberedSignIn,
  };
}

function failureBody(error: unknown): LoginResponse {
  if (error instanceof CasSignInError) return failed(error.reason, error.message);
  // Deliberately not the raw error: a fetch failure can carry request detail,
  // and this string goes to the client.
  return failed("network", "Network error or server exception. If this persists, please sign in with token.");
}
