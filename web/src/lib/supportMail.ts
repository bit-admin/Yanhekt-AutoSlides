/**
 * The email a Contact Support message becomes. From `<badge>@<sending domain>`
 * with the writer's name, to the deployment's support address, Reply-To the
 * writer's school address, so a maintainer's Reply reaches them. Plain text
 * and HTML carry the same content; everything the user typed is escaped in
 * the HTML and kept to one line in the subject and the display names.
 */
import {
  campusAddress,
  oneLine,
  type SupportCategory,
  type SupportClientInfo,
  type SupportProduct,
  type SupportRequest,
} from "../../shared/support";

const PRODUCT_LABEL: Record<SupportProduct, string> = { web: "Web", desktop: "Desktop" };

const CATEGORY_LABEL: Record<SupportCategory, string> = {
  bug: "Bug",
  question: "Question",
  suggestion: "Suggestion",
  account: "Sign-In & Account",
  other: "Other",
};

const OS_LABEL: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

/** Crockford base32 without the look-alikes: a reference is read aloud and typed. */
const REFERENCE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A short code for one message, in the subject and on the user's screen. */
export function newReference(random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  const bytes = random(new Uint8Array(8));
  return Array.from(bytes, (b) => REFERENCE_ALPHABET[b & 31]).join("");
}

/** A display name that cannot break out of its quotes. */
export function displayName(text: string, max = 64): string {
  const clean = oneLine(text).replace(/["<>\\]/g, "");
  return [...clean].slice(0, max).join("");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The app line: `AutoSlides Desktop 5.3.1 (macOS, arm64, Electron 45.4.1)`. */
export function appLine(product: SupportProduct, client: SupportClientInfo): string {
  const name = `AutoSlides ${PRODUCT_LABEL[product]}`;
  if (product === "web") return name;
  const parts = [
    client.os ? (OS_LABEL[client.os] ?? client.os) : null,
    client.arch ?? null,
    client.electron ? `Electron ${client.electron}` : null,
  ].filter((part): part is string => part !== null);
  const version = client.version ? ` ${client.version}` : " (version not given)";
  return `${name}${version}${parts.length ? ` (${parts.join(", ")})` : ""}`;
}

export interface SupportMailInput {
  request: SupportRequest;
  badge: string;
  name: string;
  reference: string;
  sentAt: Date;
  /** The deployment's support address. */
  to: string;
  /** The domain onboarded for sending (`notify.example.com`). */
  fromDomain: string;
}

/** The message, or null when the badge cannot make a mail address. */
export function composeSupportMail(input: SupportMailInput): EmailMessageBuilder | null {
  const { request, badge, reference, sentAt } = input;
  const replyTo = campusAddress(badge);
  if (!replyTo) return null;
  const client = request.client ?? {};
  const name = displayName(input.name) || badge;
  const product = PRODUCT_LABEL[request.product];
  const category = CATEGORY_LABEL[request.category];

  const summary: [string, string][] = [
    ["From", `${name} (${badge})`],
    ["Reply to", replyTo],
    ["App", appLine(request.product, client)],
    ["Category", category],
    ["Reference", reference],
    ["Sent", sentAt.toISOString().replace(/\.\d{3}Z$/, "Z")],
  ];
  const details: [string, string][] = [
    ["Browser", client.browser],
    ["Language", client.locale],
    ["Time zone", client.timeZone],
  ].filter((row): row is [string, string] => typeof row[1] === "string");

  const rule = "────────────────────────";
  const text = [
    ...summary.map(([k, v]) => `${k}: ${v}`),
    "",
    rule,
    request.subject,
    rule,
    "",
    request.message,
    ...(details.length ? ["", rule, "Details", rule, ...details.map(([k, v]) => `${k}: ${v}`)] : []),
    "",
  ].join("\n");

  const rows = (list: [string, string][]) =>
    list
      .map(
        ([k, v]) =>
          `<tr><td style="padding:2px 16px 2px 0;color:#606060;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td>` +
          `<td style="padding:2px 0">${escapeHtml(v)}</td></tr>`,
      )
      .join("");
  const html =
    `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;color:#0f0f0f;line-height:1.5">` +
    `<table style="border-collapse:collapse;font-size:13px">${rows(summary)}</table>` +
    `<h2 style="font-size:16px;margin:20px 0 8px">${escapeHtml(request.subject)}</h2>` +
    `<div style="white-space:pre-wrap;word-break:break-word">${escapeHtml(request.message)}</div>` +
    (details.length
      ? `<hr style="border:none;border-top:1px solid #e5e5e5;margin:20px 0 8px">` +
        `<table style="border-collapse:collapse;font-size:12px;color:#606060">${rows(details)}</table>`
      : "") +
    `</body></html>`;

  return {
    from: { email: `${badge.toLowerCase()}@${input.fromDomain}`, name: `${name} via AutoSlides` },
    to: input.to,
    replyTo: { email: replyTo, name },
    subject: `[AutoSlides ${product} · ${category}] ${request.subject} (#${reference})`,
    text,
    html,
    headers: {
      "X-AutoSlides-Product": request.product,
      "X-AutoSlides-Category": request.category,
      "X-AutoSlides-Reference": reference,
    },
  };
}
