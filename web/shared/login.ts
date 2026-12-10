// Wire contract of POST /api/login and POST /api/login/sms, shared by the
// Worker (which builds it) and the SPA (which reads it).
import type { Yanhe2Session } from "./yanhe2Session";

/** Why a sign-in did not produce a token. */
export type SignInReason =
  | "bad_request"
  | "bad_credentials"
  | "account_locked"
  | "account_inactive"
  | "account_dormant"
  | "code_rejected"
  | "captcha_required"
  | "risk_rejected"
  | "challenge_expired"
  /** The Keep Me Signed In copy is expired, tampered with, or sealed under an old key. */
  | "remembered_sign_in_expired"
  | "sms_unavailable"
  /** `sendSms: false`, the school wants a texted code, and nothing could seal the flow. */
  | "sms_deferred"
  | "sms_send_failed"
  | "unsupported_page"
  | "network"
  /**
   * HTTP 429: too many sign-in requests from here for now. The SPA reads it
   * off the status (with `retryAfterSeconds`), whatever the body says.
   */
  | "rate_limited"
  | "unknown";

/** The fields of Yanhekt `/v1/user` the SPA uses. */
export interface YanhektUser {
  badge: string;
  nickname: string;
  gender?: number;
  phone?: string;
}

/**
 * The Yanhe 2.0 half of a completed sign-in. It never fails the sign-in:
 * - `skipped`: this deployment does not attempt it
 * - `no_session`: CAS would not reuse the campus session for Yanhe 2.0
 * - `rejected`: Yanhe 2.0 did not issue or accept a session
 * - `account_mismatch`: its account is not the Yanhekt badge
 * - `unavailable`: timeout, network failure, or no badge to bind it to
 */
export type Yanhe2SignIn =
  | { status: "signed_in"; session: Yanhe2Session }
  | { status: "skipped" | "no_session" | "rejected" | "account_mismatch" | "unavailable" };

/** A sign-in stopped before its code was texted; `/login/sms/send` texts it. */
export interface DeferredSignIn {
  resumeToken: string;
  resumeNonce: string;
  /** Seconds the token (and so the chance to text the code in this flow) lasts. */
  expiresIn: number;
}

export interface SmsChallenge {
  phoneHint: string;
  resumeToken: string;
  resumeNonce: string;
  /** Seconds the resume token stays valid. */
  expiresIn: number;
  /** Resend Code only: CAS sent nothing new, the earlier code is still valid. */
  stillValid?: true;
}

/**
 * 200 `signed_in`, 202 `sms_required` or `sms_deferred`, 400/401 `failed`
 * (and 429, read by the SPA as `failed` `rate_limited`).
 * `yanhekt.user` is the Worker's own `/v1/user` read of the new token; it is
 * missing when that read failed, and the SPA then verifies the token itself.
 */
export type LoginResponse =
  | {
      status: "signed_in";
      yanhekt: { token: string; user?: YanhektUser };
      yanhe2: Yanhe2SignIn;
      /** Only when the request asked `rememberMe`; opaque, opened only by the Worker. */
      rememberedSignIn?: string;
    }
  | { status: "sms_required"; sms: SmsChallenge }
  /** `sendSms: false` and the school wants a code: none sent; the flow, sealed for `/login/sms/send`. */
  | { status: "sms_deferred"; deferred: DeferredSignIn }
  | {
      status: "failed";
      reason: SignInReason;
      error: string;
      /** `rate_limited` only: seconds to wait before the next sign-in request. */
      retryAfterSeconds?: number;
    };
