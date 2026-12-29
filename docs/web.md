# `web/`: the browser client

A browser rebuild of the desktop shell and playback, served at `www.yanhekt.org`: a Hono Worker (`src/`) in front of a Vue 3 SPA (`frontend/`). The same Worker serves the Index API and the slide-share API for the static frontends in [`share/`](share.md). The user guide is [`web/README.md`](../web/README.md); this page is for changing it.

The tracked tree is the honest public Worker: what a third-party clone would deploy.

```
web/
├── src/                    Worker (Hono)
│   ├── index.ts            finalizeApp(createApp())
│   ├── app.ts              createApp() mounts routes; finalizeApp() is LAST
│   ├── env.ts              Env bindings
│   ├── lib/                yanhektEndpoints, yanhe2Endpoints, campusSso, resumeSeal, rememberedSignIn, recordedMedia, upstream, body, yanhektSignature, edgeCache, shortLinks, lectureMeta, shareLink
│   ├── lib/courseIndex/    Index search (D1), params, ranking, Yanhekt details, test database
│   ├── indexer/            byte-identical copies of indexer/src (never edit here)
│   └── routes/             yanhektProxy, yanhe2Proxy, login, recordedMedia, aiProxy, courseIndex, shortLinks
├── shared/                 wire types shared by Worker and SPA (login)
├── frontend/               Vue 3 SPA (Vite)
│   └── src/                App.vue, router/, stores/, composables/, lib/, workers/, i18n/, legal/, demo/
├── wrangler.example.jsonc
├── vite.config.ts | vite.demo.config.ts | vite.webvpn.config.ts
└── README.md
```

---

## Contents

1. [Commands](#1-commands)
2. [Worker](#2-worker)
3. [Frontend](#3-frontend)
4. [Demo at `/demo/`](#4-demo-at-demo)
5. [WebVPN edition at `/webvpn/`](#5-webvpn-edition-at-webvpn)
6. [Differences from the desktop](#6-differences-from-the-desktop)
7. [Gotchas](#7-gotchas)

---

## 1. Commands

```bash
cd web
cp wrangler.example.jsonc wrangler.jsonc
npm run cf-typegen          # worker-configuration.d.ts (gitignored)
npm run build               # Vite → dist/, THEN dist/demo/ and dist/webvpn/ (order matters)
npm run dev                 # wrangler dev :8787, serves dist/
npm run dev:web             # Vite :5173, proxies /api /hls → :8787
npm run demo                # static /demo/ only
npm run typecheck && npm run typecheck:web && npm test
npm run screenshots         # demo captures → web/docs/*.png (English UI)
npm run deploy              # build + wrangler deploy
```

`npm run build` must run before `wrangler dev` / `deploy` (`assets.directory` is `./dist`). The root Vite build **empties** `dist/`; the demo and WebVPN builds must run after it.

**Special modes** dress Home for an occasion, with a scene at its top. The words are in the scene, so the header greeting is hidden.

| Mode | When | Home |
|---|---|---|
| `spring-festival` | Two days before Chinese New Year to the 7th of the first month | Red and gold cut paper, with the year's animal on the sun |
| `dragon-boat` | Two days before the festival to the day | A crew rowing between misty peaks |
| `teachers-day` | 8–10 September | A blackboard that writes itself |
| `mid-autumn` | Two days before the festival to the day after | The full moon rising over a lotus lake |
| `christmas` | 18–28 December | A snowy valley, and snow on the course covers |
| `new-year` | 29 December – 3 January | Fireworks over Beijing; the years follow the date |
| `mourning` | Only when configured | Black and white, with lanterns on Tolo Harbour for the victims of the Tai Po fire |

Each holiday also hangs its own garland under the header and puts something on the logo, and its scene answers a click.

- **By the calendar:** `HOLIDAYS` in `frontend/src/lib/specialMode.ts`, by the visitor's own date, every year, with nothing to deploy. The first match wins, so Mid-Autumn comes before Teachers' Day when they meet. The mode is picked once per page load.
- **Lunar dates:** the `LUNAR` table in the same file, from the Hong Kong Observatory, 2027 to 2040. The browser's own Chinese calendar (`Intl`) is not used, because it is a day out when a new moon falls near midnight (Chinese New Year 2027 and 2030). After the table's last year the lunar festivals stop showing until rows are added.
- **Configured:** build with `VITE_SPECIAL_MODE` set (in the shell or `web/frontend/.env.local`) to one of the modes, or to `off` for no mode at all. It wins over the calendar until the next build without it. An unknown name stops the build.
- **Each mourning is its own:** the comments at the top of `components/special/MourningHero.vue` and `lib/special/mourningScene.ts` say where to change the words and the picture, and how to add a portrait.
- **Demo:** the demo build ignores both kinds; the demo dev server does not, so `VITE_SPECIAL_MODE=mourning npm run demo` previews a mode without an account.

The canvas scenes are in `frontend/src/lib/special/`, their components in `frontend/src/components/special/`; only the current mode's scene is downloaded. A scene animates only while it is on screen and is a still picture under `prefers-reduced-motion`.

Tests (`npm test`): Vitest in the node environment over `src/**`, `frontend/src/**` and `shared/**`; `vitest.setup.ts` shims `localStorage` because modules read it at import time. They cover the resume seal, the Yanhekt golden signature, the `/api/yanhekt` and `/api/yanhe2` gates and allowlists (`createApp().request` + a stubbed `fetch`), the recorded-media routes (stubbed `caches` + `fetch`), the Index API (search, ranking, params and Yanhekt details against an in-memory `node:sqlite`), short links, and much of the SPA's logic.

---

## 2. Worker

### Lifecycle

`createApp()` mounts the real routes; nothing sends CORS headers, so every route is same-origin only. `finalizeApp(app)` registers the JSON 404 for leftover `/api/*` and the `ASSETS.fetch` SPA fallback. **Always register finalize last**: Hono resolves to the first matching handler, so a catch-all registered too early shadows everything after it, and a router mounted after `finalizeApp` is dead. `src/index.ts` exports `default finalizeApp(createApp<Env>())`.

### Routes

| Path | Module | Notes |
|---|---|---|
| `/api/yanhekt/*` | `routes/yanhektProxy.ts` | Allowlisted proxy to `cbiz.yanhekt.cn` with the injected signature ([below](#yanhekt-proxy)) |
| `GET /api/yanhe2/*` | `routes/yanhe2Proxy.ts` | Allowlisted proxy to `aita.yanhekt.cn`, table in `lib/yanhe2Endpoints.ts` (exact paths, each marked read or write, because aita GETs can write). The browser's aita JWT is the Bearer (JWT shape checked, else 403 before upstream); redirects are not followed (a 3xx becomes 502); no cookies |
| `POST /api/login` | `routes/login.ts` | Password CAS. 200 `signed_in` (token + profile), **202** `sms_required`, or `failed`; types in `web/shared/login.ts` |
| `POST /api/login/sms/send` | `routes/login.ts` | Sealed `sms_deferred` flow → texts the first code; sealed `sms_required` flow → Resend Code. **202** `sms_required` with a fresh token (`sms.stillValid` when CAS kept the earlier code) |
| `POST /api/login/sms` | `routes/login.ts` | Sealed resume + code |
| `POST /api/login/webvpn` | `routes/webvpnLogin.ts` | WebVPN edition (§5): `{ticket}`, a CAS ticket for Yanhekt → its token. The browser then checks the token as it does a pasted one; types in `web/shared/webvpnLogin.ts` |
| `POST /api/ai/classify` | `routes/aiProxy.ts` | Builtin AI. The browser sends only `{ mode: "single" \| "batch", images: [base64 PNG, …] }` (`single` exactly one image, `batch` 1–4; else 400); the Worker writes the chat-completions body itself, copying the image bytes in without decoding or parsing them, which would take more CPU than Workers Free allows per request (10 ms), and checking only that each image starts and ends as base64 (prompt from `src/lib/aiPrompt.ts`, a byte copy of the frontend's `lib/ai/prompt.ts`; `max_tokens` 100, temperature 0, no stream, thinking off) and sends it to the `AI_SERVICE` Worker's `/v1/chat/completions` (service binding) with only `Content-Type`/`Accept`, never cookies or the Authorization header. The service's chat-completions answer comes back as it is (errors too). Other `/api/ai` paths 404, other methods 405. Unbound → 503 |
| `GET /api/index/*` | `routes/courseIndex.ts` | The Index API over D1 `YANHEKT_DB` ([below](#index-api), contract [index-api.md](index-api.md)). Unbound → 503 |
| `/api/share/shorten`, `/api/share/get`, `/api/share/meta` | `routes/shortLinks.ts` | Slide-share short links in KV `SHARE_KV` and lecture details ([below](#slide-share-short-links)). Unbound KV → 503 |
| `GET /api/support/identity`, `POST /api/support` | `routes/support.ts` | Contact Support: a signed-in user's message, sent to the team by email ([below](#contact-support)). Mail service not set up → 503 |
| `GET /hls/playlist.m3u8`, `GET /hls/segment` | `routes/recordedMedia.ts` | Recorded HLS signed and streamed by this Worker ([below](#recorded-media)). Any other path under `/hls/` is a plain-text 404 |

Login routes sit **outside** the Yanhekt Bearer gate. Request bodies are capped (`lib/body.ts` `BODY_LIMITS`), and every upstream fetch goes through `lib/upstream.ts` `fetchUpstream` (a header deadline, tied to the request's abort signal).

### Yanhekt proxy

Every SPA request to `/api/yanhekt/*` must send `Authorization: Bearer <32-hex>`. A missing or malformed token **403s before any upstream fetch** (`/^[0-9a-f]{32}$/i`), so the Worker is not an open proxy. The gate checks the format only.

The allowlist and the Bearer rule live in `src/lib/yanhektEndpoints.ts`: reads match the longest prefix, writes match exactly, and each endpoint says `forward`, `omit` or `omit-unless-personal`. **Omit** strips the user's Bearer upstream on anonymous-safe reads (course list, exact `/v1/course`, exact `/v1/live`, the current term, the public live list); exact matching keeps `/v1/course/subscription/list` authenticated. **Keep** the Bearer on `/v1/course/session` (it carries `user_progress`), session lists, personal lists, subscriptions, notes, `/v1/user`, logout and MinIO. `yanhektEndpoints.test.ts` fails when `lib/api.ts` or `notesClient.ts` names a path the table lacks. The full matrix is [yanhekt/api.md §3](yanhekt/api.md#3-auth-vs-anonymous); how the SPA chooses endpoints is [yanhekt/requests.md §5](yanhekt/requests.md#5-the-web-app).

Query strings are forwarded **verbatim** (PHP-style `semesters[]=`). Non-GET bodies stream as raw `ArrayBuffer` with the incoming `Content-Type` (MinIO multipart).

### Recorded media

`lib/recordedMedia.ts` + `routes/recordedMedia.ts`: a cloud port of the desktop's `videoProxyService.ts`, recorded path only. It signs Yanhekt's recorded VOD (`cvideo.yanhekt.cn`) so hls.js, or any HLS player, can stream it from this origin. Live streams play unsigned from the CDN.

**Shape.** `GET /hls/<path>` streams `https://cvideo.yanhekt.cn/<path>`, e.g. `/hls/vod/2025/09/16/46531323/0/Video1/Video1.m3u8`. Playlist (`.m3u8`) vs segment is told by extension. The path below the prefix is the CDN path: no login token, no `u=`/`t=` query, nothing of the viewer.

**Gate, before cache or upstream.** The path must be a plain recording path — under `/vod/` or a `/vod-<name>/` sibling such as `/vod-lxx/` or `/vod-yhkt/` (lowercase letters and digits), no empty / `.` / `..` segments, no encoded `/` or `\` — else a plain 404 (junk must not ride the shared cache). Of the query only `nocache`, `sid` and `p` are read; the rest is ignored and never reaches the CDN. Redirects (the CDN answers none in practice) are followed by hand, at most 3 hops, each on a Yanhekt host and never https → http; otherwise 502. `&nocache=1` bypasses the VOD cache read and write, and a playlist carries it into child URLs. Same-origin only: no CORS headers; any method other than GET → 405.

**Shared anonymous video token.** `GET https://cbiz.yanhekt.cn/v1/auth/video/token?id=0` with the client signature headers and no user Bearer, cached under a synthetic Cache API key for Yanhekt's expiry minus 30 s (floor 60 s). Concurrent mints in one isolate share one Promise; `tokenGeneration` stops a mint begun before a rejection from being cached. A CDN 403 drops the token, mints a fresh one (skipping the cache) and re-signs, up to 3 attempts. The viewer's login token never reaches the CDN.

**Shared VOD cache.** Recorded content is token-independent and immutable, so raw playlists and full 200 segment bodies are keyed by `md5(upstream URL)` alone, 6 h, per PoP, best-effort. Segments `tee()` to the viewer and into the cache (`waitUntil`, so a hang-up still fills it); a ranged miss streams uncached. Playlists are read up to `BODY_LIMITS.playlist` (4 MB) and never from a non-200 body; segments declared over 64 MB stream uncached. A cold playlist fetch finishes in the background even if the player gives up, so its retry finds the cache warm. In a rewritten playlist a path-relative child line is left as it is (it already resolves under `/hls/…`); a root-relative or absolute `cvideo.yanhekt.cn` address becomes `/hls/<path>`, root-relative so it works on every host the Worker answers on and behind the Vite proxy; a line that resolves to another host refuses the whole playlist (502).

**Watch progress piggyback.** The hls.js fragment loader, while playing, appends `&sid=<session id>&p=<seconds>` to the segment URLs it fetches and sends the viewer's login token as `Authorization: Bearer` on those requests only (not on playlist, prefetch or paused fetches). The Worker then `PUT`s `/v1/course/session/user/progress` inside `waitUntil` with that Bearer: the one place the token reaches Yanhekt, and only when `sid`, `p` and the Bearer are all present. A Worker `fetch` is a subrequest, so this costs no extra request ([yanhekt/requests.md §6](yanhekt/requests.md#6-watch-progress)). Missing or bad params mean no report, never an error; `sid` and `p` never reach the cache key (a test pins that).

**Placement.** `placement.region` pins the Worker next to AWS Hong Kong, the closest region to the recording origin in Beijing, so every Worker fetch from cvideo takes that short link. The Worker has no network gate of its own; it serves whoever reaches it.

### Index API

`routes/courseIndex.ts` + `lib/courseIndex/`: read-only over the D1 database `yanhekt-index` that [`indexer/`](../indexer/README.md) fills. The web app calls it, and so does the Index site in [`share/`](share.md): the wrangler config routes `search.<zone>/api/index/*` to this Worker, so the site's calls are same-origin. Paths: `search`, `terms` (from the var `INDEX_TERMS`, edited and redeployed each term), `courses/{id}/sessions`, and `courses/{id}/yanhekt[/sessions]`, which read Yanhekt live and anonymously (at most 40 sessions per call: one external subrequest each, under the Workers Free plan's 50, with up to two Cache API calls on the same quota). Paths stay unversioned; changes are additive.

- **The D1 layout is the indexer's** (`indexer/src/d1model.ts`): a slim projection of the local crawl database, sized for D1's free plan (500 MB, 100k rows written and 5M read per day). `courses` carries each course's `session_ids`; there is no sessions table. The Worker never writes it. `lib/courseIndex/testDb.ts` seeds an in-memory `node:sqlite` through the indexer's own upload statements (`src/indexer/`, byte-identical copies), so a layout change breaks these tests.
- **Search never scans a table, and reads one term.** `course_grams` (`term`, `gram`, `course_id`; primary key in that order, `WITHOUT ROWID`) holds CJK 2-character pieces of course and teacher names and `w:` + other words of them per term, plus `n:` + registrar code under the empty term. Both sides split text with `indexer/src/grams.ts`; a search word is looked up by non-overlapping pieces (`大学物理` → `大学`, `物理`). Round 1: one batch reading at most 33 entries per key, plus the whole query as registrar code or course id. Round 2: the smallest complete key's courses by id; only if every key is common, an `INTERSECT` of all keys in D1. **Never add a query that scans `courses`.**
- **Verification mirrors the grams** (`searchRank.ts` `scoreWord`, drift-paired with the desktop's local search): a CJK word must be contained in the name or a teacher; another word must start a word of them; 1-character words and English filler words only narrow; word matches count only in the searched term. A query that is a course's whole registrar code (`number`, = Yanhe 2.0 `kcwybm`) or its id matches in any term. Keep `number` in D1: it is how courses are matched between Yanhekt and Yanhe 2.0 for terms Yanhekt's own search no longer lists.
- **Search rules (owner):** `q` is 2–64 characters, at most 6 words, AND; exactly one term per word search, and `term` may be left out only for an identifier query; minimal answers (ids + card fields; clients read details by id); no course code, schedule, college, level or category in D1 or the index endpoints; teachers are names only. A pasted session link is refused.
- **Terms are ours:** `courses.term` (`2026-2027-1`) is computed by the indexer from `school_year` + `semester`, never from Yanhekt semester tag ids.
- **Cache until the next upload.** Each upload writes `meta.data`; the router reads it at most once a minute per instance and puts it in every Cache API key (`lib/edgeCache.ts`, edge TTL a week), so cached answers stay valid until the data changes. Browser `max-age=300`.
- **D1 allows 100 bound parameters per query.** Id lists are passed as one JSON string and read with `json_each(?)`.
- **Yanhekt answers** on the `/yanhekt` endpoints: only the resource's not-found code (`12111010` course, `12121010` session) is `gone`; `12121028` is `expired`; anything else is `unavailable` and not cached.

### Slide-share short links

`routes/shortLinks.ts`, for the `/v1` viewer in [`share/`](share.md) (the wrangler config routes `share.<zone>/api/share/*` here) and the desktop app:

| Method | Path | Behaviour |
|---|---|---|
| `POST` | `/api/share/shorten` | `{ fragment }` → `{ id, url }`. At most 32 KiB; must pass `decodeSharePayload` (`lib/shareLink.ts`, an identical copy of the viewer's). The id is the first 10 base62 characters of the fragment's SHA-256, so the KV write happens once per fragment; `url` is under the calling host |
| `GET` | `/api/share/get?id=` | `{ fragment, meta }` |
| `GET` | `/api/share/meta?courseId=&sessionId=` | `{ ok, meta }`, edge-cached 3600 s |

`lib/lectureMeta.ts` reads titles from Yanhekt anonymously. When the Index stands in for an unavailable course and Yanhekt supplied no session title, it uses `第N次课` if the session is in that course's indexed list (`N` is its 1-based position in ascending session id order, not an official title or week number). KV `SHARE_KV` holds short links only.

### Contact Support

`routes/support.ts`, wire types in `web/shared/support.ts`. Both routes take the Yanhekt token as `Authorization: Bearer` and look the account up on Yanhekt's `/v1/user` themselves, so the name, the badge and the reply address never come from the request; neither sets a cookie or stores anything.

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/support/identity` | `{ name, badge, replyTo }`, `replyTo` being `<badge>@bit.edu.cn` |
| `POST` | `/api/support` | `{ product: "web" \| "desktop", category, subject, message, client? }` → `{ reference }`. Subject one line, at most 120 characters; message 10–5000; `client` (app version, OS, architecture, Electron, browser, language, time zone) is optional and anything malformed in it is dropped. The body is checked before Yanhekt is asked |

Errors are `{ error }`: `bad-token` 401 (Yanhekt refused the token), `unsupported-account` 403 (the badge cannot make a mail address), `bad-request` 400 with `field`, `rate-limited` 429, `upstream-unavailable` 502 (Yanhekt unreachable), `send-failed` 502, `unavailable` 503.

The email goes out through the `send_email` binding `SUPPORT_MAIL`, from `<badge>@SUPPORT_FROM_DOMAIN` (a domain onboarded for Cloudflare Email Sending) with the writer's name, to `SUPPORT_TO` (a verified destination address, which costs nothing and counts against no quota), Reply-To `<badge>@bit.edu.cn`. The subject carries the app, the category and the reference (`[AutoSlides Desktop · Bug] … (#ABCD2345)`); text and HTML bodies carry the same content, everything typed escaped in the HTML. Any of the three unset → both routes 503.

The page is `/support` (`components/support/SupportPage.vue`), opened in its own tab from the Feedback modal and from the desktop app's Feedback menu. The desktop link is `/support?token=…&app=desktop&version=…&os=…&arch=…&electron=…`: the token is that account's own, for this page only. It is read at startup (`lib/supportLaunch.ts`), taken out of the address bar, held in memory and never stored or used to sign the browser in (the sign-in link intake skips `/support`). Without one, the page uses the browser's own sign-in. The page shows who is writing, says a maintainer replies to the school address (which the user must have activated) and lists what goes with the message.

### Sign-in

A Worker cannot park a half-finished CAS flow. `/api/login` answers **202** `sms_required` with an AES-GCM-sealed bag (cookies + second-factor context, 300 s, nonce-bound) that the SPA posts to `/api/login/sms`.

- Sealing needs `SSO_RESUME_KEY`. **Unset is supported**: second-factor accounts degrade to the token-paste error, so a clone still deploys.
- The resume token is a **session secret**: held in `authStore` and mirrored to this tab's `sessionStorage` (`stores/signInResume.ts`) until spent, cancelled or expired, so a reload returns to the code step without texting another code; never `localStorage`. The code step offers **Resend Code** 60 s after each text (the wait survives a reload); inside the code's validity CAS sends nothing and says the last code still holds. A renewal held back for its code keeps its sealed flow there too (`autoslides.deferredFlow`), and a dead session's renewal its Keep Me Signed In copy (`autoslides.deferredRenewal`).
- The RSA step needs PKCS#1 v1.5 → `nodejs_compat` + `node:crypto`.
- The same sign-in can also connect Yanhe 2.0: a second CAS leg in its own cookie jar with its own time budget; none of its outcomes fails the Yanhekt sign-in. No device is remembered: BIT has its trusted-device manager switched off, so the Worker sends `trustDevice: false` and returns no device cookies (the SPA deletes the retired `autoslides.ssoDevice` key). When the login page names the USTC risk engine, the password form carries the fields BIT's own page sends when the engine is missing (`risk_payload` = sealed `{"error":true}`), with no fingerprint request: the engine is not deployed at BIT (see the desktop doc). **Keep Me Signed In** stores sealed `rs1.` credentials; renewal reuses `/api/login`. Renewals the SPA starts by itself (a dead Yanhekt token on page load, a run-out or refused Yanhe 2.0 session on page load or when the tab is shown again) send `sendSms: false`: at a second factor the Worker stops before texting a code and answers **202** `sms_deferred` with the CAS flow sealed like the SMS resume bag (300 s, nonce-bound; `failed` / `sms_deferred` without `SSO_RESUME_KEY`). The app then takes the user to the login page's **Use Your Saved Sign-In** panel (returning them to the page they were on afterwards); **Continue** there sends the code, because the user asked for it: `POST /api/login/sms/send` texts it in the sealed flow (answering `sms_required`), and only when that flow is gone (`challenge_expired`) does the SPA sign in from the start. A Yanhe 2.0 renewal keeps the working Yanhekt token, so the open page sees no identity change. A copy the school refuses (bad password, locked, inactive or dormant account) is forgotten.
- **HTTP 429 on the sign-in routes** (from anything that paces them) reads as `failed` `rate_limited`, whatever the body, with the wait from `Retry-After` (a minute when absent, at most ten). The SPA then holds that kind of request, in memory only, until the wait is over: signing in and checking a code (`/api/login`, `/api/login/sms`) apart from texting one (`/api/login/sms/send`). The login page counts the wait down on its error line and disables the button it holds; the code step keeps the typed code, and Resend Code's own countdown covers a held text. A renewal the SPA started by itself that is held back keeps the Keep Me Signed In copy and leads to the saved sign-in panel, as one stopped at a code does. Builtin AI already retries a 429 after its `Retry-After`.

The Worker logs nothing about sign-in (`observability` off).

---

## 3. Frontend

Mirrors the desktop **shell** (left navigator, no right panel) and playback. Vue Router **history** mode in production (`frontend/src/router/`): `/`, `/live`, `/recorded`, `/recorded/:courseId`, `/subscriptions`, `/playlists`, `/playlist/:playlistId`, `/search`, `/slides/:folderName?`, `/notes/:noteId?`, `/settings`, `/login`, `/apps`, `/docs`, `/docs/:slug`, `/docs/dev/:page`, `/player/live/:courseId`, `/player/recorded/:courseId/:sessionId`, plus `/connection`, `/test`, `/terms`, `/privacy`, `/copyright` (`/disclosure` redirects to `/privacy`). The SPA fallback is on the Worker's asset side (`not_found_handling: "single-page-application"`).

**Startup is lazy:** no request at boot; session verification runs from `router.beforeEach` for routes without `meta.skipSession`.

**Re-checking a sign-in that died while the page was open.** The visit verifies the stored token once; after that a token can still stop working (it expires, or the account signs out in another tab). So `lib/workerFetch.ts` wraps every call to our own Worker (`lib/api.ts`, `lib/yanhe2Api.ts`, `notesClient.ts`, the builtin AI in `llmClient.ts`, `indexApi.ts`): the Worker's own sign-in refusal (HTTP 401 with `error: "sign-in-required"`) triggers one re-check of the stored token (`GET /api/yanhekt/v1/user`, single-flight in `authStore`) and one retry of the request; a second refusal, or a token the re-check finds dead, falls into the usual signed-out handling (Keep Me Signed In renewal included). Any other 401 (Yanhe 2.0's, for an expired session, relayed as it is) goes straight to its caller. A sign-out sends `cas/logout` at once and, if a `/v1/user` check was still unanswered, once more after it is answered, unless the user has signed in again meanwhile, so the sign-out is the last word. The signed-in tab also re-checks hourly while visible and when shown again after more than an hour. Playback re-checks on an hls.js load 401 alongside its retries, and native HLS (which hides the status) re-checks once on a media error before reloading at the current time. Each tab also follows the sign-in other tabs store (`followStoredSignIn`): a new token for the same account is taken over without a request, another account's is checked like a stored token on page load, and a sign-out elsewhere signs this tab out, so no tab keeps sending a token another tab has replaced.

**Storage** (all versioned `v: 1`; an unknown `v` is skipped, not deleted): `autoslides.yanhektSession`, `autoslides.yanhe2Session` (the Yanhe 2.0 JWT, kept in the browser like aita's own site), `autoslides.rememberedSignIn`, `autoslides.enrolledCourses` / `enrolledSync`, `autoslides.subscribedCourses` / `subscribedSync`, `autoslides.currentTerm`. Per-account cache keys use `identityKey(token)`, never the token text; `identityGeneration`, `adoptAttempts` and `signOuts` in `authStore` guard against late answers.

**Yanhe 2.0.** Sign-in connects Yanhekt and Yanhe 2.0 together (combined CAS sign-in or the bookmarklet, `lib/bookmarklet.ts`, which must stay self-contained); any Yanhe 2.0 verification failure blocks the whole sign-in. With it the web adds earlier-term enrolled courses, bookmark sync for Subscribed, and on recorded lectures **Server Slides** (with Post-process and Save) and **Server Transcript** with captions (`useServerSlides`, `useTranscript`). Images come straight from aita's `/ai-nginx/` (CORS `*`, `credentials: 'omit'`); nothing is downloaded until CC or the transcript is clicked. Caption timing is measured against the classroom mic AAC from the CDN first (no relay), the screen stream through the relay only when the mic is absent or silent; results are kept in IndexedDB `autoslides-captions`. Yanhe 2.0-only courses are never rows on the web (there is no aita playback).

**Enrolled and Subscribed** are ports of the desktop services (drift pairs `enrolledRefresh`, `pinSync`, `pinSyncPlan`, `pinSnapshots`, `yanhe2Bookmarks`, …). A full sync runs at most every 10 minutes per account; a toggle writes at once plus a light sync 1.5 s later.

**Course playlists** are the desktop app's, kept in step through the same Yanhekt notes (drift pairs `coursePlaylists`, `playlistMerge`, `playlistNoteStore`, `playlistService`; state in `composables/coursePlaylists.ts`). `/playlists` shows a card per playlist and `/playlist/:playlistId` one playlist's courses, both in the Subscriptions grid. The lists and what the notes last held share one key, `autoslides.coursePlaylists`: a sync record without its lists would read as a deletion and delete the playlists on every device. Courses only Yanhe 2.0 has stay in the playlist but are not shown.

**Playback.** Recorded playback goes through this Worker's `/hls/` routes ([above](#recorded-media)); live uses raw CDN URLs. Safari before iOS 17.1 and browsers without MSE fall back to **native HLS** (`canPlayType("application/vnd.apple.mpegurl")`). Watch progress rides segment requests, with a direct `PUT` only on pause and close ([yanhekt/requests.md §6](yanhekt/requests.md#6-watch-progress)); never add an interval heartbeat on the web.

**Slide extraction** is the same SSIM pipeline in Web Workers; pixels live in IndexedDB (`frontend/src/lib/slideStore.ts`, `lib/idb.ts`). `SlideRecord.aiDecision` persists phase-3 verdicts so re-runs skip already-judged files. Slides stay in the browser that made them; **Settings → Data Control** (also in the user menu) exports them all to one Slides DB file and imports such a file (`lib/slideArchive.ts`: a stored ZIP named `.asbak` with `autoslides-slides.json` plus the PNGs; an import adds slides and never overwrites one already there), and **Clear All Data** signs out and deletes the site's localStorage, sessionStorage and IndexedDB (`lib/localData.ts`; in the WebVPN edition only its own `autoslides.` keys, since all sites there share one storage). Post-processing has the same phases; auto-crop and 3b are always on when AI filtering is enabled. Builtin AI is the same-origin `POST /api/ai/classify`, which takes only the images (the Worker adds the prompt); a custom provider is called from the browser with the frontend's copy of the same prompt.

**Notes** keeps ordinary Yanhekt note and folder CRUD, search, PDF/Markdown export and image sharing. Saves serialise through `noteSaveChain`; a failed save stays dirty with Retry Save. Manual image inserts use MinIO; the notice that anyone with a note image's link can open it is dismissible for one Notes visit, not stored. Image share links are built from existing note images, with legacy timeline support ([slides.md §4](slides.md#4-share-links)). **Course Sync** is a drift-checked port of the desktop's.

**PDF.** Bookmarks use UTF-16 hex outlines, so CJK folder names need no embedded font; body CJK still needs a standalone TTF (not `.ttc` / CFF). See `frontend/public/fonts/README.md`.

**Connection page** (`/connection`, `components/ConnectionPage.vue`, logic in `lib/connection/`). Linked from the sidebar footer and the first-run notice. It costs no Worker request: the edge city, IP and protocol come from `/cdn-cgi/trace` (answered by Cloudflare's edge), the Worker's placement is compiled in at build time (`vite.shared.ts` `buildPlacement` reads wrangler `placement.region` into `__PLACEMENT__`), and the registry record comes from APNIC (then rdap.org) straight from the browser.

**Lists that load as you scroll** (Live, Search; `frontend/src/lib/listPager.ts`). Pages grow with the scroll: 18, 18, 36, 72, then 72 each. Every size is a multiple of 6, so the 3-, 2- and 1-column grids have no part-filled row before the end, and divides the rows asked for before it, because Yanhekt takes a page number and not an offset. The next page is asked for with one screen left below. A page that fails leaves the cards in place and is asked for again on a scroll at least 3 s later. The other course lists load whole.

**Documentation** (`/docs`, `components/docs/`, catalogue in `frontend/src/docs/`). Linked from the sidebar (above GitHub) and from the desktop app (Documentation in the user menu and the Help → AutoSlides menu, and Settings → AI, open `/docs`; Official Website opens `/apps`). The home has three columns: AI guides, User Guides and Developer Docs; an article page shows the catalogue on the left and the article's headings on the right. An AI guide is bilingual data rendered in the reader's language, with its screenshots bundled as assets. A User Guide is an app's GitHub README. Developer Docs are the Markdown files under this repository's `docs/`: the list is `docs/README.md`'s tables (under each heading, a row whose first cell links to a Markdown file; a file outside `docs/` opens on GitHub), and `/docs/dev/<path without .md>` shows one file. Everything from GitHub goes through `lib/githubDoc.ts` over `lib/github.ts` (GitHub's API renders the Markdown; the Apps page's mirror fallback), one fetch per file per page load, restyled by the page's own prose styles (`docProse.css`) rather than GitHub's stylesheet. Links between docs pages stay on the site; links to code open on GitHub. So a new developer doc appears once it has a row in `docs/README.md`.

**Not indexed.** The whole site asks search engines to stay out: `index.html` has `<meta name="robots" content="noindex, nofollow">` (it is the file the SPA serves for every route, and the demo's too) and `public/_headers` sends `X-Robots-Tag: noindex, nofollow`. `public/robots.txt` allows crawling on purpose, since a crawler barred by robots.txt never reads the noindex; having the file also stops the SPA fallback from answering `/robots.txt` with `index.html`.

**Bundle.** `vite.shared.ts` sets `__VUE_OPTIONS_API__: false` (every SFC is `<script setup>`) and a `framework` chunk; lazy routes keep `defineOptions({ name })` for KeepAlive. `persistConfig()` lists fields explicitly: add new `WebConfig` fields there.

---

## 4. Demo at `/demo/`

A **second** static build of the same frontend (`vite.demo.config.ts` → `dist/demo`), run after the main build. Compile-time `__DEMO__` switches the router to **hash** history, because the Workers SPA fallback would otherwise serve the **root** `index.html` for `/demo/live`. `demo/isolateStorage.ts` swaps `localStorage` for an in-memory copy and suffixes every IndexedDB name with `-demo` (same origin as the real app). `demo/main.ts` must run **before** `main.ts` is evaluated, because stores read `localStorage` at import time.

The demo makes **no API request, ever**: `demo/transport.ts` answers every `/api/*` path (Yanhe 2.0 data in `demo/demoYanhe2.ts`), the Connection page's trace, beacon and registry lookups, and 404s the rest; a new client call needs a demo answer. What `fetch` never sees goes through the slots in `lib/demoRegistry.ts`. Deleting `frontend/src/demo/` + `vite.demo.config.ts` leaves a fully real app.

---

## 5. WebVPN edition at `/webvpn/`

A **third** static build of the same frontend (`vite.webvpn.config.ts` → `dist/webvpn`), for people who open the site inside the school WebVPN. A small script in `index.html` sends them there, and the user menu links the two sides (**Open in WebVPN** / **Leave WebVPN**). `/vpn` is the short link to it, also among the links at the foot of the sidebar. Compile-time `__WEBVPN__` is `false` in the other builds.

- **Getting there.** On campus the school's DNS may have no address for `webvpn.bit.edu.cn`. `/vpn` (`components/WebvpnPage.vue`) is a page of the main site that first requests WebVPN's icon (`lib/webvpn/reach.ts`): any answer within 4 seconds and it moves on to the edition, otherwise it suggests the desktop app, a network off campus, or, for a proxy app, DNS over HTTPS for that name and the campus servers for the other school names (the campus network blocks plain DNS to the usual public servers). Its hash can name the page to open (`/vpn#/recorded`). The user menu makes the same check when it opens, and **Open in WebVPN** leads to `/vpn` unless WebVPN answered. A page cannot see which DNS server is in use, so the text names DNS only as the usual cause.
- **One script, shipped as text.** WebVPN rewrites scripts in a way that breaks modules, so the build makes one file without imports, named `.txt`, and the page loads it. The page must run it as `(0, eval)(code)`: a method call such as `window.eval(code)` reaches WebVPN's own `eval`, which rewrites every `a[b]` in the app and makes image work take seconds. A worker with its own script file does not run there, so the two small workers (slide comparison, hashes) are inside the script and start from a Blob. The page's theme script runs the same way, or it would read WebVPN's copy of `localStorage` instead of the saved settings.
- **Addresses.** Hash routes and a relative base, since the path has a prefix inside WebVPN.
- **Recorded video** plays from Yanhe 2.0 when the lecture is there, and from our own `/hls/` relay when it is not, or when it fails there. If the two platforms date a lecture differently, the relay plays it and the player shows a notice.
- **Live** plays straight from Yanhekt's servers, through a small worker whose requests WebVPN does not touch, whichever way WebVPN is set to treat workers (`lib/webvpn/direct.ts`). On campus Chrome first asks to allow local network access; without it live does not play.
- **Watch progress** is saved once a minute while Yanhe 2.0 plays, and when a lecture is paused, closed or left. The relay's save with every segment only happens while the relay plays.
- **Course covers** are always the bundled one, because WebVPN refuses the server Yanhekt's covers are on.
- **Slides:** extraction, post-processing, saving server slides, the Slides page, cropping and PDF/ZIP export work as on the main site. Auto Crop's worker is 10 MB, so it is a second `.txt` file, downloaded when first used (`lib/webvpn/cropWorker.ts`).
- **AI filtering** uses the built-in service only. A custom provider's key and images would pass through WebVPN instead of going straight to the provider.
- **Left out:** Notes, the Lab and the demo link.
- **Sign-in and storage** are the main site's, plus **Continue with WebVPN Sign-In**, which uses the campus session WebVPN's own sign-in leaves inside WebVPN: no password, no texted code (`lib/webvpn/sso.ts`). The page asks CAS for a Yanhekt ticket with `method=POST` (a redirect would end on a host WebVPN refuses, out of the page's sight) and our Worker trades it for the token. Yanhe 2.0 signs in entirely inside WebVPN, and its JWT is read from aita's `_token` cookie. The campus session itself is never read or sent.
- **Keep Me Signed In** beside that button stores only the account (`autoslides.webvpnSignIn`). On a page load with no working Yanhekt token, or no Yanhe 2.0 session, the page then signs that account in again by itself, and nobody else: another person's WebVPN sign-in in the same browser is left alone. Signing out forgets it.

Its own modules are in `frontend/src/lib/webvpn/` and `composables/video/webvpnRecording.ts`.

---

## 6. Differences from the desktop

These are the ones that cause bugs when porting a fix:

1. No right panel, no task or download queues, no download by session id, no local filesystem, no Lectures workspace, no Qt Extractor, no Web Capture or Yuketang, no Watch Notes, no persistent log file, no local ONNX ML (LLM only), no high-speed playback watchdog, no Yanhe 2.0 playback.
2. Native HLS on older iOS and MSE-less browsers.
3. `String()` at every Yanhekt id boundary.
4. Notes is web-only; Pinned (desktop) vs Subscribed (web) is intentional.
5. IndexedDB stores `ArrayBuffer`s, never `Blob`s ([below](#indexeddb-blobs-on-webkit)).
6. SMS sign-in is two requests with a sealed bag instead of a parked cookie jar.
7. Recorded playback is this Worker's `/hls/` routes, not a localhost port.
8. No local course index: callers must pass the course's term, and session lists use `/v1` only ([yanhekt/requests.md §5](yanhekt/requests.md#5-the-web-app)).
9. Every request is a billed Worker request, so a request saved matters more than on the desktop.

---

## 7. Gotchas

### IndexedDB Blobs on WebKit

**Never re-`put` a `Blob`**: WebKit detaches it, and later reads throw `NotFoundError` / `WebKitBlobResource error 1`. Store `ArrayBuffer`; rebuild a short-lived `Blob` on read. `slideStore.upgradeSchema` steps by `oldVersion`.

### Manifest retries

`hls.startLoad()` cannot retry a manifest that never loaded (a cold open can outlast the manifest timeout). `retryNetworkLoad` in `useVideoErrorRecovery.ts` re-issues `loadSource(hls.url)` for manifest failures. Drift group `videoErrorRecovery`.

### Look-alike handlers

`PlaybackPage` has several look-alike `@seek` blocks; check which component a new listener landed on (typecheck will not). `$t('x') || 'fallback'` is dead code. Never call `useRouter()` outside setup.
