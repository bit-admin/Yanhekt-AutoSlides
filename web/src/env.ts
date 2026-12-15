/**
 * Bindings available to the AutoSlides Web Worker.
 *
 * - ASSETS: static-assets fetcher serving the frontend in ./public.
 * - SSO_RESUME_KEY: key the Worker seals the mid-login state of an SMS second
 *   factor with (see lib/resumeSeal.ts). Not a campus or Cloudflare credential —
 *   just a random string this Worker encrypts to itself with. Supplied by the
 *   `vars` block of the gitignored wrangler configs. Optional: with nothing
 *   bound, password login still works but cannot complete an SMS challenge, and
 *   the frontend falls back to the token-paste flow.
 * - YANHEKT_DB: the `yanhekt-index` D1 database (filled by indexer/), read by
 *   the Index API. Unset → `/api/index/*` 503.
 * - INDEX_TERMS: terms the Index offers, newest first, comma-separated.
 * - SHARE_KV: slide-share short links. Unset → `/api/share/*` 503.
 * - AI_SERVICE: the builtin AI Worker (service binding) behind `/api/ai/*`.
 *   Unbound → 503.
 * - SUPPORT_MAIL / SUPPORT_TO / SUPPORT_FROM_DOMAIN: Contact Support
 *   (`/api/support*`): a send_email binding, the address messages go to (a
 *   verified destination of the account) and the domain onboarded for sending.
 *   Any unset → 503.
 */
import type { IndexDb } from "./lib/courseIndex/d1";

export interface Env {
  ASSETS: Fetcher;
  SSO_RESUME_KEY?: string;
  /** `yanhekt-index` (D1), read-only here. Unset → `/api/index/*` 503. */
  YANHEKT_DB?: IndexDb;
  /** Terms the Index offers, newest first (`2026-2027-1,2025-2026-2`). Edit and redeploy when a term's data is uploaded. */
  INDEX_TERMS?: string;
  /** Slide-share short links (id → share fragment). Unset → `/api/share/*` 503. */
  SHARE_KV?: KVNamespace;
  /** Builtin AI Worker, serving `/v1/chat/completions`. Unbound → `/api/ai/*` 503. */
  AI_SERVICE?: Fetcher;
  /** Sends Contact Support messages. Unbound → `/api/support*` 503. */
  SUPPORT_MAIL?: SendEmail;
  /** Where Contact Support messages go. Unset → 503. */
  SUPPORT_TO?: string;
  /** The sending domain; messages come from `<badge>@` it. Unset → 503. */
  SUPPORT_FROM_DOMAIN?: string;
}
