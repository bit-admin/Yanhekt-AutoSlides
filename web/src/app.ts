/**
 * Shared route table for the AutoSlides Web Worker.
 *
 * Mounts every real API route; none sends CORS headers (same-origin only). Any deployment built on
 * top of this (extra routes, different bindings) calls createApp() to get a
 * fully-wired app, mounts its own routes, then calls finalizeApp() — keeping
 * the catch-all 404 and the static-asset fallback registered last so they
 * don't shadow routes added afterwards.
 */
import { Hono } from "hono";
import type { Env } from "./env";
import { createLoginRouter } from "./routes/login";
import { webvpnLoginRouter } from "./routes/webvpnLogin";
import { yanhektProxyRouter } from "./routes/yanhektProxy";
import { yanhe2ProxyRouter } from "./routes/yanhe2Proxy";
import { HLS_PREFIX } from "./lib/recordedMedia";
import { recordedMediaRouter } from "./routes/recordedMedia";
import { aiProxyRouter } from "./routes/aiProxy";
import { courseIndexRouter } from "./routes/courseIndex";
import { shortLinksRouter } from "./routes/shortLinks";
import { supportRouter } from "./routes/support";

/**
 * `combinedSso` lets a password sign-in also mint a Yanhe 2.0 session from the
 * same CAS session. Off unless the host opts in, so an app built from this
 * factory never contacts aita.yanhekt.cn by accident.
 */
export function createApp<TEnv extends Env = Env>({ combinedSso = false } = {}) {
  const app = new Hono<{ Bindings: TEnv }>();

  app.route("/api/yanhekt", yanhektProxyRouter);
  app.route("/api/yanhe2", yanhe2ProxyRouter);
  app.route("/api/ai", aiProxyRouter);
  app.route("/api/index", courseIndexRouter);
  // Slide-share short links for the /v1 viewer (on the share hostname) and the desktop app.
  app.route("/api/share", shortLinksRouter);
  // Contact Support: a signed-in user's message, sent to the team by email.
  app.route("/api/support", supportRouter);
  // The WebVPN edition's sign-in, from a campus ticket.
  app.route("/api/login/webvpn", webvpnLoginRouter);
  app.route("/api", createLoginRouter(combinedSso));
  // Recorded HLS, signed here.
  app.route(HLS_PREFIX, recordedMediaRouter);

  return app;
}

/**
 * Attach the trailing catch-alls: a JSON 404 for unmatched API paths, then
 * the static-asset fallback for everything else. Call this last, after any
 * extra routes have been mounted on top of createApp().
 */
export function finalizeApp<TEnv extends Env>(app: Hono<{ Bindings: TEnv }>) {
  app.all("/api/*", (c) => c.json({ success: false, error: "Not Found" }, 404));
  app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
  return app;
}
