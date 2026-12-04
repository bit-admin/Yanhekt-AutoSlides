/**
 * The campus SSO risk engine ("USTC") fields of the password form.
 *
 * When the login page says `riskSystemSwitch` = USTC, the school's own page
 * loads the engine's fingerprint script (its address is the SSO setting
 * `risk.properties.riskSystemUrl`), and sends the token it returns (sealed
 * with the page key) with the password, or `{"error":true}` when the script or
 * the engine fails. At BIT the switch is on but the engine is not deployed:
 * the script and everything under `/ustc-rba-front/` answer 404, so every
 * browser sends `{"error":true}`.
 *
 * Sign-in proper therefore sends exactly that, with no request and no cookie.
 * Developer → SSO can still post a fingerprint (a fixed desktop-Chrome profile
 * matching the transport's headers, plus a long-lived `device` cookie) to
 * `/ustc-rba-front/fp`, to see whether that has changed.
 */
import CryptoJS from 'crypto-js';

export const RISK_FINGERPRINT_URL = 'https://sso.bit.edu.cn/ustc-rba-front/fp';
export const DEVICE_COOKIE = 'device';
export const GROUP_COOKIE = 'riskSystemGroupId';
/** Long enough to be kept with the remembered-device cookies. */
export const DEVICE_COOKIE_LIFETIME_MS = 180 * 24 * 60 * 60 * 1000;

/** What the login page publishes about its risk engine. */
export interface RiskPage {
  riskSystem: string;
  targetSystem: string;
  siteId: string;
}

/** The parts of a CAS transport the fingerprint needs. */
export interface RiskTransport {
  readonly userAgent: string;
  /** A cookie the CAS host holds in this jar, or "". */
  cookieValue(name: string): string;
  /** Set a cookie on the CAS host, durable until `expiresAt` (epoch ms). */
  setCookie(name: string, value: string, expiresAt: number): void;
  /** POST JSON to the risk engine and parse its JSON answer; throws on failure. */
  postJson(url: string, body: unknown): Promise<unknown>;
}

/** The browser the fingerprint describes: desktop Chrome on a Mac, like the headers. */
const PROFILE = {
  fonts: ['Arial', 'Helvetica Neue', 'PingFang SC', 'Times New Roman'],
  deviceMemory: 16,
  hardwareConcurrency: 10,
  timezone: 'Asia/Shanghai',
  cpuClass: 'not available',
  platform: 'MacIntel',
  language: 'zh-CN',
  screenResolution: [956, 1470],
  platformAuthenticator: 'support',
} as const;

function sha256(value: string): string {
  return CryptoJS.SHA256(CryptoJS.enc.Utf8.parse(value)).toString(CryptoJS.enc.Hex);
}

/** How the page's script prints a value before hashing it (JSON, no spaces). */
function js(value: unknown): string {
  return JSON.stringify(value);
}

export function usesRiskEngine(page: RiskPage): boolean {
  return page.riskSystem.trim().toUpperCase() === 'USTC';
}

/** A new `device` cookie value, as the page makes one: SHA-256 of the time. */
export function newDeviceCookieValue(now = Date.now()): string {
  return sha256(String(now));
}

/** The fingerprint body for the risk engine. */
export function buildFingerprint(cookieValue: string, userAgent: string, groupId = ''): Record<string, string> {
  const values = {
    fonts: js(PROFILE.fonts),
    deviceMemory: String(PROFILE.deviceMemory),
    hardwareConcurrency: String(PROFILE.hardwareConcurrency),
    timezone: js(PROFILE.timezone),
    cpuClass: js(PROFILE.cpuClass),
    platform: js(PROFILE.platform),
    language: js(PROFILE.language),
    screenResolution: js(PROFILE.screenResolution),
  };
  return {
    fonts: sha256(values.fonts),
    deviceMemory: sha256(values.deviceMemory),
    hardwareConcurrency: sha256(values.hardwareConcurrency),
    localgroupId: groupId,
    timezone: values.timezone,
    cpuClass: sha256(values.cpuClass),
    platform: values.platform,
    language: values.language,
    screenResolution: values.screenResolution,
    fingerprint: sha256(Object.values(values).join('')),
    cookieValue,
    userAgent,
    platformAuthenticator: PROFILE.platformAuthenticator,
  };
}

/** The engine's token, top level or under `data`; "" when absent. */
export function riskResponseToken(answer: unknown): string {
  if (!answer || typeof answer !== 'object') return '';
  const top = (answer as { responsetoken?: unknown }).responsetoken;
  if (typeof top === 'string' && top.trim()) return top;
  const data = (answer as { data?: unknown }).data;
  const nested = data && typeof data === 'object' ? (data as { responsetoken?: unknown }).responsetoken : undefined;
  return typeof nested === 'string' ? nested : '';
}

/** The `device` cookie this jar presents to the engine, made (and kept) when missing. */
export function ensureDeviceCookie(transport: RiskTransport, now = Date.now()): string {
  const existing = transport.cookieValue(DEVICE_COOKIE);
  if (existing) return existing;
  const value = newDeviceCookieValue(now);
  transport.setCookie(DEVICE_COOKIE, value, now + DEVICE_COOKIE_LIFETIME_MS);
  return value;
}

/** What goes in `risk_payload`: the engine's token, or the page's own error marker. */
export async function riskPayload(transport: RiskTransport): Promise<Record<string, unknown>> {
  const device = ensureDeviceCookie(transport);
  const groupId = transport.cookieValue(GROUP_COOKIE);
  try {
    const answer = await transport.postJson(RISK_FINGERPRINT_URL, buildFingerprint(device, transport.userAgent, groupId));
    const token = riskResponseToken(answer);
    if (token) return { token, groupId };
  } catch {
    /* the engine did not answer: say so, as the page does */
  }
  return { error: true };
}

/**
 * The extra password-form fields: `captcha_payload` always (an empty one, as
 * the page sends when no captcha was shown), and the risk fields when the page
 * uses the engine. `encrypt` seals a value with the page key, like the password.
 * Without a transport no request is made and `risk_payload` is the page's own
 * answer when the engine cannot be reached, `{"error":true}` — what BIT's page
 * always sends, its engine not being deployed.
 */
export async function riskFormFields(
  page: RiskPage,
  encrypt: (plaintext: string) => string,
  transport: RiskTransport | null = null,
): Promise<Record<string, string>> {
  const fields: Record<string, string> = { captcha_payload: encrypt('{}') };
  if (!usesRiskEngine(page)) return fields;
  const payload = transport ? await riskPayload(transport) : { error: true };
  fields.risk_payload = encrypt(JSON.stringify(payload));
  fields.targetSystem = page.targetSystem || 'sso';
  fields.siteId = page.siteId || 'sourceId';
  fields.riskEngine = 'true';
  return fields;
}
