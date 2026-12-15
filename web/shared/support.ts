// Wire contract of Contact Support (GET /api/support/identity, POST
// /api/support), shared by the Worker (which checks it) and the SPA (which
// builds it). Both routes take the Yanhekt token as `Authorization: Bearer`
// and read the account from Yanhekt themselves, so nothing about who is
// writing comes from the request body.

/** The school's mail domain: every reply goes to `<badge>@` this. */
export const CAMPUS_MAIL_DOMAIN = "bit.edu.cn";

/** Where the school's webmail lives, for activating the account. */
export const CAMPUS_MAIL_URL = "https://mail.bit.edu.cn";

export const SUPPORT_PRODUCTS = ["web", "desktop"] as const;
export type SupportProduct = (typeof SUPPORT_PRODUCTS)[number];

export const SUPPORT_CATEGORIES = ["bug", "question", "suggestion", "account", "other"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUBJECT_MAX = 120;
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 5000;

/**
 * Details about the app the message is about. All optional; a value that does
 * not look like what it claims to be is dropped, never an error.
 */
export interface SupportClientInfo {
  /** Desktop app version (`5.3.1`). */
  version?: string;
  /** Desktop `process.platform`. */
  os?: string;
  /** Desktop `process.arch`. */
  arch?: string;
  /** Desktop Electron version. */
  electron?: string;
  /** The browser's user agent. */
  browser?: string;
  /** The page's UI language (`en`, `zh-CN`). */
  locale?: string;
  /** IANA time zone (`Asia/Shanghai`). */
  timeZone?: string;
}

export interface SupportRequest {
  product: SupportProduct;
  category: SupportCategory;
  subject: string;
  message: string;
  client?: SupportClientInfo;
}

/** `GET /api/support/identity`: who a message would come from. */
export interface SupportIdentity {
  name: string;
  badge: string;
  /** `<badge>@bit.edu.cn`: where the reply goes. */
  replyTo: string;
}

/** `POST /api/support` 200. */
export interface SupportSent {
  /** Short code in the email's subject, shown to the user. */
  reference: string;
}

/**
 * Error codes, in `{ error }` with the status:
 * - `bad-token` 401: no Bearer, or Yanhekt refused it.
 * - `unsupported-account` 403: the account's badge cannot make a mail address.
 * - `bad-request` 400, with `field`: the body is not a valid request.
 * - `rate-limited` 429.
 * - `upstream-unavailable` 502: Yanhekt could not be reached to check the token.
 * - `send-failed` 502: the mail service refused or failed.
 * - `unavailable` 503: this deployment has no mail service set up.
 */
export type SupportError =
  | "bad-token"
  | "unsupported-account"
  | "bad-request"
  | "rate-limited"
  | "upstream-unavailable"
  | "send-failed"
  | "unavailable";

const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:[-+][0-9A-Za-z.-]{1,32})?$/;
const OS_VALUES = new Set(["darwin", "win32", "linux"]);
const ARCH_VALUES = new Set(["arm64", "x64", "ia32"]);
const LOCALE_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;
const TIME_ZONE_RE = /^[A-Za-z0-9/_+-]{1,64}$/;
const BROWSER_MAX = 400;

/** Printable ASCII only: a user agent is never anything else. */
const PRINTABLE_ASCII_RE = /^[\x20-\x7e]+$/;

/** Badges become a mail address's local part, so only plain letters and digits. */
export const BADGE_RE = /^[A-Za-z0-9]{1,32}$/;

/** The reply address for a badge, or null when the badge cannot make one. */
export function campusAddress(badge: string): string | null {
  return BADGE_RE.test(badge) ? `${badge.toLowerCase()}@${CAMPUS_MAIL_DOMAIN}` : null;
}

function pick(value: unknown, ok: (s: string) => boolean): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && ok(trimmed) ? trimmed : undefined;
}

/** The client details worth keeping; anything malformed is left out. */
export function cleanClientInfo(raw: unknown): SupportClientInfo {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: SupportClientInfo = {
    version: pick(r.version, (s) => VERSION_RE.test(s)),
    os: pick(r.os, (s) => OS_VALUES.has(s)),
    arch: pick(r.arch, (s) => ARCH_VALUES.has(s)),
    electron: pick(r.electron, (s) => VERSION_RE.test(s)),
    browser: pick(r.browser, (s) => s.length <= BROWSER_MAX && PRINTABLE_ASCII_RE.test(s)),
    locale: pick(r.locale, (s) => LOCALE_RE.test(s)),
    timeZone: pick(r.timeZone, (s) => TIME_ZONE_RE.test(s)),
  };
  for (const key of Object.keys(out) as (keyof SupportClientInfo)[]) {
    if (out[key] === undefined) delete out[key];
  }
  return out;
}

/** Line breaks, tabs and other control characters out; runs of space collapsed. */
export function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Control characters out except line breaks and tabs; CRLF to LF. */
export function cleanMessage(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
    .trim();
}

/** Characters as the user counts them (a CJK character or an emoji is one). */
export function charLength(text: string): number {
  return [...text].length;
}

export type SupportRequestCheck =
  | { ok: true; request: SupportRequest }
  | { ok: false; field: "body" | "product" | "category" | "subject" | "message" };

/** Check and tidy a request body (already parsed from JSON). */
export function checkSupportRequest(raw: unknown): SupportRequestCheck {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, field: "body" };
  const r = raw as Record<string, unknown>;
  if (!SUPPORT_PRODUCTS.includes(r.product as SupportProduct)) return { ok: false, field: "product" };
  if (!SUPPORT_CATEGORIES.includes(r.category as SupportCategory)) return { ok: false, field: "category" };
  if (typeof r.subject !== "string") return { ok: false, field: "subject" };
  const subject = oneLine(r.subject);
  if (!subject || charLength(subject) > SUBJECT_MAX) return { ok: false, field: "subject" };
  if (typeof r.message !== "string") return { ok: false, field: "message" };
  const message = cleanMessage(r.message);
  const length = charLength(message);
  if (length < MESSAGE_MIN || length > MESSAGE_MAX) return { ok: false, field: "message" };
  return {
    ok: true,
    request: {
      product: r.product as SupportProduct,
      category: r.category as SupportCategory,
      subject,
      message,
      client: cleanClientInfo(r.client),
    },
  };
}
