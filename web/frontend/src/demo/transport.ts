/**
 * The demo's whole data layer: one `fetch` wrapper.
 *
 * Every network call the frontend makes is a `fetch` to a relative URL — the
 * Yanhekt proxy (`/api/yanhekt/*`), login, notes, MinIO uploads,
 * the AI endpoint, share links. Wrapping `fetch` once therefore replaces what
 * the desktop app needs fourteen override slots and ~20 call sites to do, and
 * it means the demo exercises the app's real code paths: `authStore` signs
 * itself in by verifying a token, `useCourseList` paginates, the notes editor
 * saves. Nothing knows it is talking to a stub.
 *
 * The demo makes no API request: an `/api/*` path nothing here answers is a
 * 404, never sent on. Only the site's static files (and `data:` / `blob:`
 * URLs) reach the real `fetch`.
 */

import * as demo from "./demoData";
import { demoSignIn, demoYanhe2 } from "./demoYanhe2";
import { campusAddress } from "../../../shared/support";

type Fetch = typeof window.fetch;

/** Yanhekt's envelope. `unwrapEnvelope` in lib/api.ts reads exactly this. */
function envelope(data: unknown): Response {
  return json({ code: 0, message: "", data });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Slow a route down a touch so loading states are reachable, never janky. */
function delay<T>(value: T, ms = 90): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

function num(params: URLSearchParams, key: string, fallback: number): number {
  const raw = Number(params.get(key));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/**
 * A canned AI verdict: "every frame is a slide", so a post-processing run
 * started from the UI completes instead of erroring. A request with one image
 * (extraction folders) and one with several (server slides) answer in their
 * own shapes.
 */
/** The builtin classifier: `{ mode, images }` in, a chat-completions body out. */
function aiCompletion(body: unknown): Response {
  let request: { mode?: unknown; images?: unknown } = {};
  try {
    if (typeof body === "string") request = JSON.parse(body) as typeof request;
  } catch {
    // An unreadable body reads as one image.
  }
  const images = Array.isArray(request.images) ? request.images.length : 1;
  const content = JSON.stringify(
    request.mode === "batch"
      ? Object.fromEntries(Array.from({ length: images }, (_, i) => [`image_${i}`, "slide"]))
      : { classification: "slide" },
  );
  return json({
    id: "demo",
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: "autoslides-demo",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  });
}

/** Routes under `/api/yanhekt/*`. Returns null when the path is unhandled. */
function yanhekt(path: string, params: URLSearchParams, method: string): Response | null {
  if (path === "/v1/user") return envelope(demo.demoUser());
  if (path === "/v1/cas/logout") return envelope(null);
  if (path === "/v1/tag/semester/default") return envelope(demo.demoDefaultSemester());

  if (path === "/v2/live/list") {
    const personal = params.get("user_relationship_type") === "1";
    return envelope(demo.demoLiveList(params.get("keyword") ?? "", personal));
  }

  if (path === "/v2/course/list") {
    return envelope(
      demo.demoCourseList(
        num(params, "page", 1),
        num(params, "page_size", 16),
        params.get("keyword") ?? "",
        params.getAll("semesters[]").map(Number).filter(Number.isFinite),
      ),
    );
  }

  if (path === "/v2/course/private/list") {
    return envelope(demo.demoPersonalCourseList(num(params, "page", 1), num(params, "page_size", 16)));
  }

  if (path === "/v1/course/subscription/list") return envelope(demo.demoSubscriptionList());
  // Subscribing is local-only in the demo: the store keeps its own list.
  if (path === "/v1/course/subscription") return envelope(null);

  if (path === "/v1/course") return envelope(demo.demoCourseDetail(params.get("id") ?? ""));
  if (path === "/v2/course/session/list" || path === "/v1/course/session/list") {
    return envelope(demo.demoSessionRows(params.get("course_id") ?? ""));
  }
  // One broadcast, for a cold live player link.
  if (path === "/v1/live") {
    const live = demo.demoLive(params.get("id") ?? "");
    return live ? envelope(live) : json({ code: 12121010, message: "service runtime exception", data: [] });
  }
  // Video detail: stream URLs for a cold player link, and the classroom mic
  // sidecar. Demo lectures have no mic — `audio: ""` keeps
  // `hasMicAudio` false so the player never mounts an <audio> element.
  if (path === "/v1/video") return envelope(demo.demoVideo(params.get("id") ?? ""));

  // Watch progress. The demo has no server-side history and must not pretend
  // to write any — `[]` is exactly what Yanhekt returns for a never-watched
  // session, so the player starts at 0 whether or not the toggle is on.
  // A cold player link also reads the session itself from here.
  if (path === "/v1/course/session") {
    const detail = demo.demoSessionDetail(params.get("session_id") ?? "");
    return detail ? envelope(detail) : json({ code: 12121010, message: "service runtime exception", data: [] });
  }
  if (path === "/v1/course/session/user/progress") return envelope({ success: true });

  if (path === "/v1/note/group/list") return envelope(demo.demoNoteGroups());
  if (path === "/v1/note/list") return envelope(demo.demoNoteList(params.get("keyword") ?? ""));
  if (path === "/v1/note") {
    if (method === "GET") {
      const detail = demo.demoNoteDetail(Number(params.get("id")));
      return detail ? envelope(detail) : json({ code: 12111010, message: "note not found" });
    }
    // Create / rename / delete: accepted, and forgotten on reload.
    return envelope({ id: Math.floor(Date.now() / 1000), success: true });
  }
  if (path === "/v1/note/content") return envelope(null);
  if (path === "/v1/note/group") return envelope(null);
  if (path === "/v1/minio/upload") {
    // Note images "upload" to a data URI, so the editor shows them right back.
    return envelope({ url: demo.slideSvg("已上传的图片", ["演示模式不会真的上传"], "") });
  }

  return null;
}

/** Everything outside the Yanhekt proxy. Returns null when unhandled. */
function siteRoutes(path: string, params: URLSearchParams, body: unknown): Response | null {
  // The Connection page: Cloudflare's trace, for a made-up
  // visitor on a documentation address who entered in Amsterdam.
  if (path === "/cdn-cgi/trace") {
    return new Response(
      "fl=demo\nh=demo.invalid\nip=192.0.2.10\nts=1767225600.000\nvisit_scheme=https\nuag=demo\ncolo=AMS\nsliver=none\nhttp=http/2\nloc=CN\ntls=TLSv1.3\nsni=plaintext\nwarp=off\ngateway=off\nrbi=off\nkex=X25519\n",
      { headers: { "Content-Type": "text/plain" } },
    );
  }

  if (path === "/api/login" || path === "/api/login/sms/send") {
    // Always answer with the second factor (texting a deferred one's code too): it is the interesting half of the
    // flow, and the demo's whole point is showing what sign-in looks like.
    return json(
      {
        status: "sms_required",
        sms: {
          phoneHint: "138****0137",
          resumeToken: "demo-resume-token",
          resumeNonce: "demo-nonce",
          expiresIn: 300,
        },
      },
      202,
    );
  }

  if (path === "/api/login/sms") {
    return json({
      status: "signed_in",
      yanhekt: { token: demo.DEMO_TOKEN, user: demo.demoUser() },
      yanhe2: { status: "signed_in", session: demoSignIn() },
    });
  }

  // Contact Support: the demo account, and a send that goes nowhere.
  if (path === "/api/support/identity") {
    const user = demo.demoUser();
    return json({ name: user.nickname, badge: user.badge, replyTo: campusAddress(user.badge) ?? "" });
  }
  if (path === "/api/support") return json({ reference: "DEMO2026" });
  if (path === "/api/ai/classify") return aiCompletion(body);
  // The course index (earlier-term search, session-id fallback).
  if (path === "/api/index/search") {
    const q = params.get("q") ?? "";
    if ([...q.trim()].length < 2) return json({ error: "query-too-short", message: "too short", param: "q" }, 400);
    return json(demo.demoIndexSearch(q, params.get("term") ?? ""));
  }
  const indexSessions = /^\/api\/index\/courses\/(\d+)\/sessions$/.exec(path);
  if (indexSessions) {
    const found = demo.demoIndexSessions(indexSessions[1]);
    return found ? json(found) : json({ error: "not-found", message: "not in the demo index" }, 404);
  }

  return null;
}

/** Hosts the app talks to directly (no Worker in front). */
function externalRoutes(url: URL): Response | null {
  if (url.hostname === "rdap.apnic.net" && url.pathname.startsWith("/ip/")) {
    return json({
      port43: "whois.apnic.net",
      name: "DEMO-NET",
      country: "CN",
      handle: "192.0.2.0 - 192.0.2.255",
      startAddress: "192.0.2.0",
      endAddress: "192.0.2.255",
      cidr0_cidrs: [{ v4prefix: "192.0.2.0", length: 24 }],
      remarks: [{ title: "description", description: ["Documentation address block (demo)"] }],
      type: "ASSIGNED PORTABLE",
      status: ["active"],
      events: [{ eventAction: "registration", eventDate: "2010-01-01T00:00:00Z" }],
      entities: [
        {
          roles: ["abuse"],
          handle: "DEMO-AP",
          vcardArray: ["vcard", [["fn", {}, "text", "Demo Abuse Desk"], ["email", {}, "text", "abuse@demo.invalid"]]],
        },
      ],
    });
  }
  if (url.hostname === "api.github.com" && url.pathname.endsWith("/contents/docs/README.md")) {
    // Developer Docs' catalogue: one table row, in docs/README.md's shape.
    return new Response(
      '<article class="markdown-body"><div class="markdown-heading"><h2 class="heading-element">Start here</h2>' +
        '<a id="user-content-start-here" class="anchor" href="#start-here"></a></div>' +
        '<table><thead><tr><th>Page</th><th>What it covers</th></tr></thead><tbody>' +
        '<tr><td><a href="overview.md">overview.md</a></td><td>The packages and how they fit together</td></tr>' +
        "</tbody></table></article>",
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
  if (url.hostname === "api.github.com" && (url.pathname.endsWith("/readme") || url.pathname.includes("/contents/"))) {
    // A Documentation page (and the Apps page's docs tab) asks for Markdown
    // rendered as HTML, in the markup shape GitHub sends.
    return new Response(
      '<article class="markdown-body"><h1>Demo</h1><div class="markdown-heading"><h2 class="heading-element">Demo</h2>' +
        '<a id="user-content-demo" class="anchor" href="#demo"></a></div>' +
        "<p>This is the no-login tour, so the manual from GitHub is not loaded here.</p></article>",
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
  if (url.hostname === "api.github.com") {
    // The Apps page asks for the desktop app's latest release; asset names are
    // what classifyAsset() reads to sort them into macOS/Windows/Linux.
    return json({
      tag_name: "v5.0.0",
      name: "AutoSlides 5.0.0",
      published_at: "2026-09-01T09:00:00Z",
      html_url: "https://github.com/bit-admin/Yanhekt-AutoSlides/releases",
      body_html: "",
      assets: [
        { name: "AutoSlides-5.0.0-macOS-arm64.dmg", size: 138_000_000, browser_download_url: "https://demo.invalid/AutoSlides.dmg" },
        { name: "AutoSlides-5.0.0-Windows-x64.exe", size: 121_000_000, browser_download_url: "https://demo.invalid/AutoSlides.exe" },
        { name: "AutoSlides-5.0.0-Linux-x86_64.AppImage", size: 147_000_000, browser_download_url: "https://demo.invalid/AutoSlides.AppImage" },
      ],
    });
  }
  if (url.hostname.endsWith("yanhekt.cn")) return json({ error: "demo" }, 404);
  return null;
}

/**
 * Install the stub. Returns nothing: there is no uninstall, because the demo
 * build never wants the real network.
 */
export function installTransport(): void {
  const real: Fetch = window.fetch.bind(window);

  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.origin);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();

    // In-page data (the demo's own slide images): no network involved.
    if (url.protocol === "data:" || url.protocol === "blob:") return real(input, init);

    if (url.origin === window.location.origin) {
      if (url.pathname.startsWith("/api/yanhekt/")) {
        const answer = yanhekt(url.pathname.replace("/api/yanhekt", ""), url.searchParams, method);
        if (answer) return delay(answer);
      }
      if (url.pathname.startsWith("/api/yanhe2/")) {
        return delay(demoYanhe2(url.pathname.replace("/api/yanhe2", ""), url.searchParams));
      }
      const answer = siteRoutes(url.pathname, url.searchParams, init?.body);
      if (answer) return delay(answer);
      if (url.pathname.startsWith("/api/")) return delay(json({ error: "offline in demo" }, 404));
      // A static file of the site itself.
      return real(input, init);
    }

    const external = externalRoutes(url);
    if (external) return delay(external);

    // Anything else (a stray CDN image, a probe) simply fails, the way it would
    // for a visitor with no campus network. Callers all handle that already.
    return json({ error: "offline in demo" }, 503);
  }) as Fetch;
}
