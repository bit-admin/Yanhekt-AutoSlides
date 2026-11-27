/**
 * Shared route table for the AutoSlides Web Worker.
 *
 * Mounts the CORS policy and every real API route. Any deployment built on
 * top of this (extra routes, different bindings) calls createApp() to get a
 * fully-wired app, mounts its own routes, then calls finalizeApp() — keeping
 * the catch-all 404 and the static-asset fallback registered last so they
 * don't shadow routes added afterwards.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";
import { createLoginRouter } from "./routes/login";
import { yanhektProxyRouter } from "./routes/yanhektProxy";
import { yanhe2ProxyRouter } from "./routes/yanhe2Proxy";
import { relayProxyRouter } from "./routes/relayProxy";
import { configRouter } from "./routes/config";
import { shareProxyRouter } from "./routes/shareProxy";
import { aiProxyRouter } from "./routes/aiProxy";
import { copilotProxyRouter } from "./routes/copilotProxy";
import { indexProxyRouter } from "./routes/indexProxy";

/**
 * `combinedSso` lets a password sign-in also mint a Yanhe 2.0 session from the
 * same CAS session. Off unless the host opts in, so an app built from this
 * factory never contacts aita.yanhekt.cn by accident.
 */
export function createApp<TEnv extends Env = Env>({ combinedSso = false } = {}) {
  const app = new Hono<{ Bindings: TEnv }>();

  app.use(
    "/api/*",
    cors({ origin: "*", allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], allowHeaders: ["Content-Type", "Authorization"], maxAge: 86400 }),
  );

  app.route("/api/config", configRouter);
  app.route("/api/yanhekt", yanhektProxyRouter);
  app.route("/api/yanhe2", yanhe2ProxyRouter);
  app.route("/api/ai", aiProxyRouter);
  app.route("/api/copilot", copilotProxyRouter);
  app.route("/api/share", shareProxyRouter);
  app.route("/api/index", indexProxyRouter);
  app.route("/api", createLoginRouter(combinedSso));
  // Root `/playlist` + `/segment` — must match the relay Worker's exact
  // pathnames so rewritten m3u8 segment URLs stay on this origin. Register
  // here (before finalizeApp's SPA catch-all).
  app.route("/", relayProxyRouter);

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
