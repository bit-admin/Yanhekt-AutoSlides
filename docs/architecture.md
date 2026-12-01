# AutoSlides architecture

This is the developer map of this monorepo: five independently-installed packages, no root `package.json`, no npm workspaces. User-facing walkthroughs live in the root [`README.md`](../README.md) (desktop) and in each project's own README. Image-analysis maths (SSIM, pHash, ML, auto-crop) live in the [Image Analysis Technical Report](image-analysis-technical-report.pdf) — this document does not re-derive them. The second Yanhekt site, Yanhe 2.0 (`aita.yanhekt.cn`), has its own API reference in [`aita-yanhekt.md`](aita-yanhekt.md). Every call the official `www.yanhekt.cn` web app makes, including the ones AutoSlides does not use, is catalogued in [`yanhekt-www-endpoints.md`](yanhekt-www-endpoints.md).

Read this if you are about to change behaviour, port a fix across packages, add an IPC/API surface, or clone a Worker.

| Package | Path | Runtime | Public host |
|---|---|---|---|
| Desktop app | [`autoslides/`](../autoslides/) | Electron (Forge + Vite) + Vue 3 | GitHub Releases |
| Web client | [`web/`](../web/) | Cloudflare Worker (Hono) + Vue 3 SPA | [learn.ruc.edu.kg](https://learn.ruc.edu.kg) |
| Share / Index | [`share/`](../share/) | Cloudflare Worker + two React SPAs | [share.ruc.edu.kg](https://share.ruc.edu.kg) |
| Recorded HLS relay | [`relay/`](../relay/) | Cloudflare Worker (Cache API) | [relay.ruc.edu.kg](https://relay.ruc.edu.kg) |
| Session indexer | [`indexer/`](../indexer/) | Local Node CLI + SQLite (no auth), uploads to Cloudflare D1 | — (runs on your machines) |

Each package has its own `package.json` / lockfile. Commands always run **inside** the package directory (`cd autoslides && npm test`, never from the repo root — except the drift checker).

---

## Table of contents

1. [Repository layout](#1-repository-layout)
2. [How the five packages fit together](#2-how-the-five-packages-fit-together)
3. [Conventions every package shares](#3-conventions-every-package-shares)
4. [Deliberate copies and the drift checker](#4-deliberate-copies-and-the-drift-checker)
5. [`autoslides/` — Electron desktop](#5-autoslides--electron-desktop)
6. [`web/` — browser client](#6-web--browser-client)
7. [`share/` — viewer and Index API](#7-share--viewer-and-index-api)
8. [`relay/` — recorded HLS proxy](#8-relay--recorded-hls-proxy)
9. [Yanhekt API](#9-yanhekt-api)
10. [Cross-cutting protocols](#10-cross-cutting-protocols)
11. [Extraction and post-processing](#11-extraction-and-post-processing)
12. [Gotchas](#12-gotchas)
13. [CI, tests, and how to verify a change](#13-ci-tests-and-how-to-verify-a-change)

---

## 1. Repository layout

```
.
├── autoslides/          Electron desktop app (no package-level README — the root README is it)
├── web/                 Browser client: Worker (`src/`) + Vue SPA (`frontend/`)
├── share/               Share viewer (`src/` React) + Worker (v1 APIs, Index API over D1 `yanhekt-index`)
├── relay/               Recorded-HLS Worker (`src/`) + static test player (`public/`)
├── scripts/             Cross-package glue (drift checker only)
│   ├── check-drift.mjs
│   └── drift-manifest.json
├── docs/                this guide, the Yanhe 2.0 API reference, the www.yanhekt.cn endpoint catalog, the image-analysis report
│   └── images/          README screenshots (from `autoslides/scripts/process-docs.mjs`) and the app icon
├── .github/workflows/   ci.yml, release.yml, indexer.yml
├── README.md            Desktop user guide + (this) architecture pointer
└── LICENSE              Apache-2.0
```

There is **no** root `package.json`. GitHub Actions `cd`s into each package.

Worker config is split on purpose:

- Tracked template: `wrangler.example.jsonc` (comments, binding *names*, dummy domain).
- Gitignored live file: `wrangler.jsonc` (custom domain, KV/D1 ids, secrets).

First deploy of any Worker:

```bash
cp wrangler.example.jsonc wrangler.jsonc   # then fill in your zone / ids
```

`web/`, `share/`, and `relay/` each gitignore `wrangler.jsonc`, `dist/` (or equivalent), and `.wrangler/`. `web/` also gitignores generated `worker-configuration.d.ts` (CI regenerates it from the example config).

---

## 2. How the five packages fit together

```
                    ┌──────────────────────────────────────┐
                    │            autoslides/               │
                    │  Electron: UI + local HLS proxy +    │
                    │  disk slides_*.                      │
                    └──────────┬─────────────┬─────────────┘
                               │             │ share fragment  
                               │ local       │
                               │ 127.0.0.1   ▼
                               │        ┌────────────┐
                               │        │  share/    │  share.ruc.edu.kg
                               │        │  KV + D1   │  /v1 viewer, / index
                               │        └─────┬──────┘
                               │              │ anonymous course/session GETs
                               ▼              ▼
                         Yanhekt  cbiz.yanhekt.cn / cvideo.yanhekt.cn / coss.yanhekt.cn
                               ▲
                    ┌──────────┴──────────┐
                    │       web/          │  learn.ruc.edu.kg
                    │  Worker + Vue SPA   │
                    └──┬───────────────┬──┘
                       │ catalog/login │ recorded HLS
                       │ /notes        │
                       │               ▼
                       │        ┌────────────┐
                       │        │  relay/    │  relay.ruc.edu.kg
                       │        │  Cache API │  /playlist, /segment
                       │        └─────┬──────┘
                       │              │ signed fetch
                       └──────────────┘
```

`indexer/` is not drawn: it runs on its own (your machines or GitHub Actions), reads Yanhekt by id without a sign-in, and writes the D1 database `share/`'s Index API reads plus the encrypted per-term files the desktop app downloads.

### Playback

| Stream | Desktop | Web |
|---|---|---|
| **Live** | Direct CDN URLs (optional campus-intranet IP mapping + NIC bind) | Direct CDN URLs (CORS-open). No relay. |
| **Recorded** | Main-process HTTP proxy on `127.0.0.1` (`videoProxyService`). Signs path + query, rewrites the playlist so segments stay on localhost. `loginToken` in the local URL is a **per-account cache key**, not forwarded to Yanhekt. | Browser talks to `relay/` (`GET /playlist`, `GET /segment`). Default policy is **direct**: the SPA uses `RELAY_PUBLIC_ORIGIN` so the viewer hits the relay's own edge. Same-origin `/playlist`+`/segment` on the web Worker **403** in that mode so a hand-written URL cannot walk around the gate. |

Electron can also expose a **LAN relay** (`localRelayService`) with Worker-compatible `/playlist`+`/segment` for phones on the same network. That is desktop-only and gated by Developer mode.

### Slides

| | Desktop | Web |
|---|---|---|
| Pixels | `slides_*` folders on disk (PNG) | IndexedDB `ArrayBuffer` (field still named `blob`) |
| Provenance | colocated `metadata.json` | same schema, stored on the folder record |
| Timeline | colocated `timeline.json` | reconstructed for share; in-memory during watch |
| Export | PDF (PDFKit) / PPTX. Watch Notes append kept slides to Obsidian or Notion | PDF (`pdf-lib`) / ZIP (`fflate`); extraction stays separate from Notes |

### Identity

Both clients speak campus CAS (`sso.bit.edu.cn`) and then hold a Yanhekt **32-hex** login token. Desktop parks a live CAS cookie jar in memory for SMS 2FA (300s, dies on renderer reload). Web cannot park a Worker isolate across minutes of SMS, so it AES-GCM-seals the half-finished flow into a `resumeToken` the SPA posts back.

### Share / Index

The `share/` v1 viewer opens compact v2/v3 fragments. Titles are hydrated from Yanhekt at read time and slide images are resolved from the public COSS bucket `images` on `coss.yanhekt.cn`. The desktop makes links from the Slides page (Share Slides, then the share-link row under each folder) and clones any link with Slides → Clone Slides from Link. Web Notes keeps its own client. The old public Index (`/v2/api/*`; its D1 database was deleted 2026-10-22) is retired: those routes answer 410 Gone, and the desktop's Public Index mode, publish and removal requests were removed (2026-10-23). Its replacement is the Index API (`/api/*`) over the course catalogue that `indexer/` crawls into D1 `yanhekt-index`, and a lookup site at `/` (`share/site/`, React, static assets) that reads only that API.

---

## 3. Conventions every package shares

### Node, tests, types

- Node **22** in CI (`electron@41` and several deps want ≥ 22.12).
- **Vitest**, `environment: 'node'`. Tests import from `'vitest'` explicitly so `tsc` needs no extra `types`.
- `npm test` / `npm run typecheck` in every package. Vue packages also run `vue-tsc` (`npx vue-tsc --noEmit` in `autoslides/`, `npm run typecheck:web` in `web/`).
- `npm audit --audit-level=moderate` must stay at **0** (CI `security` matrix). Prefer targeted `overrides` over `npm audit fix --force` (force has tried to downgrade Electron Forge and pptxgenjs).

### Worker config

| Package | `name` in wrangler | `main` | Bindings (names) |
|---|---|---|---|
| `web/` | `autoslides-web` | `src/index.ts` | `ASSETS`, optional `RELAY`, `SHARE`; vars `SSO_RESUME_KEY`, `RELAY_PUBLIC_ORIGIN`, `ALLOW_OFFCAMPUS_RELAY`, `AI_ORIGIN` |
| `share/` | `autoslides-share` | `src/worker.ts` | `ASSETS`, `SHARE_KV`, `YANHEKT_DB` (D1 `yanhekt-index` in the indexer's slim layout, read-only) |
| `relay/` | `yanhekt-proxy` | `src/index.ts` | static `public/`; **no** D1/KV. Smart Placement toward `cvideo.yanhekt.cn` |

`web/` needs `compatibility_flags: ["nodejs_compat"]` — campus SSO phone-lookup uses RSA **PKCS#1 v1.5** via `node:crypto`. Web Crypto only does OAEP.

Observability is **off** on `web/` and `relay/` in the templates: recorded URLs carry `t=` login tokens in the query string.

### Product names are per surface (owner rulings)

Do not unify these. Code ids stay frozen.

| Concept | Desktop UI | Web UI | Frozen code id |
|---|---|---|---|
| Cloud notes workspace | none since 2026-11-21 (Drive is gone as a product name; Slides has **Share Slides** / 分享幻灯片 and **Clone Slides from Link** / 从链接克隆幻灯片) | **Notes** / 笔记 | `/notes` (desktop `cloud-notes` retired) |
| Course pin | **Pinned** / 置顶 | **Subscribed** | desktop local pins vs Yanhekt subscriptions |
| Slide review | **Slides** / 课程幻灯片 | **Slides** | `slides-review` |
| Public catalog | **Public Index** / 公共索引 (menu link to the share site) | (share site) | — |

Retired user-visible names: “Results View”, “Cloud Notes”, “Cloud Index”. Do not put them in new copy.

Legacy Yanhekt groups `ASnote` and `ASuser` are ordinary folders in web Notes. Neither app provisions or repairs them.

### UI copy

- **Title Case** for nav, menus, modal titles, buttons, field labels.
- **Sentence case** for descriptions, placeholders, helper text, chips, status.
- Ellipsis is the character `…` (`U+2026`), never `...`.
- Small words (`a`, `an`, `the`, `to`, `of`, `for`, `and`, `or`, `in`, `on`) stay lowercase in titles unless first/last.

### Commits and versions

Commit subject: `<NN.NN> <area>: <description>` (e.g. `22.26 ci: …`). Increment the patch for routine work. Desktop `autoslides/package.json` version is independent of that sprint counter (read it there; this page does not repeat it). GitHub release tags are `v*`.

License: Apache-2.0 (`LICENSE`).

### Numeric Yanhekt ids

List/detail payloads return `course_id` / `session_id` / live ids as **numbers** at runtime. Router params and `Map` keys are strings. Wrap with `String(...)` at every handoff (`lookupCourseById`, route params, subscribe snapshot joins). Bare `===` against a string param silently misses.

---

## 4. Deliberate copies and the drift checker

**No package imports another package's source.** Each one deploys on its own, and a third party should be able to clone `web/` or `share/` without the Electron tree. Code that must behave the same in two places is copied instead: adapted per runtime where needed, byte for byte where it must match exactly.

The cost of copies is silent rot. Root script:

```bash
node scripts/check-drift.mjs            # CI: fail if a group's sides changed unevenly, or an identical copy differs
node scripts/check-drift.mjs --update   # re-stamp AFTER porting (or a conscious decision not to)
```

**Groups** (adapted copies): each group lists its sides, one per package, and a side lists only the files that hold the copied logic. A group is "in sync" when **no** side changed or **every** side changed since the manifest was stamped; a side counts as changed when any of its files did. Hashes live in `scripts/drift-manifest.json`.

| Group | Sides |
|---|---|
| `shareLink` | `autoslides/src/shared/shareLink.ts` ↔ `web/frontend/src/lib/notes/shareLink.ts` ↔ `share/src/lib/shareLink.ts` (share's copy is the desktop file unchanged) |
| `shareTimeline` | desktop `shareTimeline.ts` + `sidecars/timeline/types.ts` ↔ web `lib/notes/shareLink.ts` (its encode side) ↔ `share/src/lib/shareTimeline.ts` (decode only) |
| `shareResolve` | `autoslides/src/shared/shareResolve.ts` ↔ `share/src/lib/shareResolve.ts` |
| `academicTerm` | `autoslides/src/shared/academicTerm.ts` ↔ `share/src/lib/term.ts` |
| `sanitizeFileName` | `autoslides/src/shared/sanitizeFileName.ts` ↔ `web/frontend/src/lib/sanitizeFileName.ts` |
| `slideMetadataTypes` | `autoslides/src/shared/sidecars/metadata/types.ts` ↔ `web/frontend/src/lib/slideMetadataTypes.ts` (the desktop `slideMetadataTypes.ts` is only a re-export) |
| `changeDetection` | SSIM change detector (renderer processing ↔ web `lib/processing`) |
| `intervalTable` | processing interval lookup (renderer processing ↔ web `lib/processing`) |
| `phase1Duplicates` | pHash near-duplicate filter |
| `phase2Exclusion` | pHash exclusion list |
| `phase3AI` | LLM/ML classification + thresholds |
| `postCropDedup` | phase 3b after in-place auto-crop |
| `postProcessorWorker` | post-processing worker entry (renderer `shared/workers` ↔ web `workers`) |
| `watchProgress` | `autoslides/src/shared/watchProgress.ts` ↔ `web/frontend/src/lib/watchProgress.ts` |
| `displayNames` | `autoslides/src/renderer/shared/i18n/displayNames.ts` ↔ `web/frontend/src/i18n/displayNames.ts` |
| `requestCache` | `autoslides/src/renderer/shared/services/requestCache.ts` ↔ `web/frontend/src/lib/requestCache.ts` |
| `videoErrorRecovery` | HLS fatal/backoff skeleton, including manifest `loadSource` retry and the empty-recording guard |
| `yanhektCrypto` | the signing code only: `autoslides/src/shared/crypto.ts` ↔ `web/src/lib/yanhektSignature.ts` ↔ `relay/src/yanhekt.ts` |

**Identical copies** (no manifest; edit the source, then copy it over): `indexer/src/grams.ts`, `d1model.ts` and `sql.ts` → `share/src/indexer/`. The share Worker's search must split text exactly as the indexer wrote it, and share's tests seed D1 through the indexer's own upload statements.

Golden MD5 vectors (asserted in desktop `crypto.test.ts`, web and relay `yanhekt.test.ts`; `share/src/lib/copies.test.ts` and `indexer/src/yanhekt.test.ts` pin the hardcoded client signature that `share/src/lib/yanhekt.ts` and `indexer/src/yanhekt.ts` send):

- Client signature `md5(VIDEO_MAGIC + "_v1_undefined")` → `72b77856f6df3f563ab6e658631cac3d`
- Path hash `md5(VIDEO_MAGIC + "_100")` → `c3d47d7b3aa8caf2983b313cb6cd142f`

`VIDEO_MAGIC` is `1138b69dfef641d9d7ba49137d2d4875`. The literal suffix `"undefined"` on the client signature is mandatory — it is not a missing value.

Workers have no Node/WebCrypto MD5. `relay/` ships a pure-JS MD5 (`relay/src/md5.ts`); `web/` uses CryptoJS. `share/` and `indexer/` need only the constant client signature and hardcode it.

---

## 5. `autoslides/` — Electron desktop

**Identity.** `package.json` name `autoslides`, productName `AutoSlides`, version as in `package.json`, `main` `.vite/build/main.cjs`. Electron Forge 8 + Vite 8 (main and preload bundles are `.cjs`); all installers (macOS DMG, Windows NSIS, Linux AppImage/deb) go through `electron-builder.yml` on top of a Forge `--prepackaged` tree. `make:mac` (release workflow) builds an uncompressed DMG and `scripts/dmg-lzma.mjs` converts it to LZMA (ULMO; electron-builder's `dmg.format` does not offer it). `make:mac:local` is the local Mac build: index-bundle, Forge package, DropDMG `AutoSlides` profile, then signs the DMG with the local update key.

### Commands

```bash
cd autoslides
npm start              # Forge + Vite, hot reload
npm run demo           # DEMO_MODE=1, isolated userData AutoSlides-Demo
npm run lint           # ESLint, including domain-boundary import rules
npm test               # vitest run
npx tsc --noEmit && npx vue-tsc --noEmit
npm run package        # Forge package
npm run make:mac | make:win | make:linux
npm run make:mac:local # local Mac: index-bundle, Forge, DropDMG, sign
npm run screenshots:build && npm run docs:images   # Playwright → ../docs
```

### Path aliases

Configured in `tsconfig.json` and every Vite/Vitest config. **`@common` ≠ `@shared`.**

| Alias | Disk |
|---|---|
| `@main/*` | `src/main/*` |
| `@renderer/*` | `src/renderer/*` |
| `@shared/*` | `src/renderer/shared/*` |
| `@common/*` | `src/shared/*` |
| `@features/*` | `src/renderer/features/*` |

Cross-domain hops use aliases; same-domain imports stay relative. ESLint `no-restricted-imports` enforces the [dependency rules](#51-dependency-rules) — a new lint error there is a real boundary violation.

### Process topology

```
main.ts
  WindowManager, services, registerAllIpcHandlers()
        │
        ▼
preload/index.ts  ──contextBridge──►  window.electronAPI
        │
        ▼
renderer.ts → App.vue
  LeftPanel + MainContent + RightPanel
  Info tab (nav)  |  N playback tabs (kept mounted, CSS-hidden)
  Web Workers: slideProcessor, postProcessor, autoCrop, slideClassifier
```

- **Main** (`src/main.ts`): lifecycle, `BrowserWindow`, one `IpcServices` bag, one `registerAllIpcHandlers(services)` call. Privileged `asmedia://` scheme is registered **before** `app.ready`.
- **Preload** (`src/preload/`): twelve domain modules spread in `index.ts` (`platform`, `video`, `extraction`, `ai`, `export`, `course`, `update`, `webCapture`, `intranet`, `localRelay`, `notes`, `lectures`). The contract is `src/preload/electronApi.ts` (`ElectronAPI`). Each exported namespace is typed `ElectronAPI['<ns>']`, so a method added on only one side fails `tsc` in preload. `src/vite-env.d.ts` only maps it onto `Window`.
- **Renderer** (`src/renderer.ts`): load `configStore` then mount. No Pinia — module-level `reactive`/`ref` singletons.
- **Tools**: Web Capture and Yuketang are Info-tab pages, mounted on first visit and kept alive across navigation. Each keeps its own guest session in a main-process `WebContentsView` (`main/platform/guestViewManager.ts`, placed by `components/shell/GuestSurface.vue`); Web Capture uses `src/guestCapturePreload.ts`. Guest links that open popups stay in the corresponding tool guest.
- **Demo**: `src/renderer/demo/` + `src/main/demo/`. Production never imports it. Inversion of control through `@shared/overrideRegistry` (empty `overrides` object; demo bootstrap is the only writer). Deleting both `demo/` trees plus the documented guarded hooks leaves a working real app. ESLint forbids production imports of `@renderer/demo`. Screenshot-only: `window.__demoSetWatchNotesProvider` reseeds the open watch tab as Obsidian or Notion (`seedWatchNoteEntry` takes any provider's entry). No override slot — the panel does not call those bridges until a button is clicked.

Forge unpacks native bits from asar (`*.node`, `sharp`, `@img`) so Node can load binaries. ONNX Runtime Web's plain WASM pair (`ort-wasm/`) stays inside app.asar and the workers load it from there. postPackage keeps only the Chromium locale packs for the app's languages (`scripts/chromium-locales.mjs`): `en`, `en_GB`, `zh_CN`, `zh_TW`, `ja`, `ko` `.lproj` on macOS (before re-signing), `locales/{en-US,en-GB,zh-CN,zh-TW,ja,ko}.pak` on Windows and Linux. Chromium falls back to English for any other system language. Extra resources include the auto-crop detector, model licences, and the pinned FFmpeg bundle in `media-tools` (no FFprobe since 2026-11-19). Forge prepares checksum-pinned binaries for the explicit target before start/package, keeps them outside ASAR, and checks the packaged tools before signing. Runtime uses only the bundle, never PATH/system FFmpeg. Pins, commands and source/license responsibilities: [Media tools](media-tools.md). Packaged builds flip Electron fuses (`RunAsNode: false`, `OnlyLoadAppFromAsar: true`, …).

**Optional slide classifier.** Default packages, including CI and release builds, omit `slide-classifier-v1.onnx` (32.1 MiB). Set `AUTOSLIDES_BUNDLE_CLASSIFIER=1` for an offline package (e.g. `AUTOSLIDES_BUNDLE_CLASSIFIER=1 npm run make:mac`). `npm start` uses the tracked model and never downloads it. In packaged builds, the main process prepares a missing default model in the background after launch if ML is configured, or when the ML setting is saved. Actual ML use, including the Developer Image Lab even in LLM mode, joins that download or starts it as needed. Custom and bundled models take precedence. The download goes directly to the pinned GitHub v1 release, then through `gh-proxy.org` if needed, and is installed atomically only after checking the pinned size and SHA-256. There is no total deadline; an attempt gives up after 30 s without bytes. Settings shows whole-percent progress. It lives under `<userData>/models/`, outside Clear Cache; a successful download removes other pinned `slide-classifier-*.onnx` versions and stage folders left by a crash. The version is pinned: no update check, and a new model means a new release constant and file name. A deliberate deletion in Settings suppresses launch prefetch until the model is next used, explicitly downloaded, or ML is re-enabled.

### Main-process domains (`src/main/`)

| Domain | Directory | Owns |
|---|---|---|
| platform | `platform/` | `configService`, `authService` + `campusSso/`, `apiClient`, `shareService`, `intranetMappingService`, `windowManager`, `themeService`, `powerManagementService`, `cacheManagementService` |
| infra | `infra/` | `http` + `proxyRouting` (every outbound request), `intranetTransport`, `ffmpegService`, `sharpService`, `onnxModelService`, `fileDownloadService`, `logger`, `logFile` |
| video | `video/` | `videoProxyService`, `localRelayService`, `m3u8DownloadService`, `slideVideoService`, `asmediaProtocol`, posters/thumbnails |
| extraction | `extraction/` | `slideExtractionService`, `slideMetadataService`, `slideTimelineService`, `qtExtractorService`, `extractorHelper/` (AutoSlides Extractor Helper install and updates) |
| ai | `ai/` | `llmApiService`, `aiFilteringService`, `aiPromptsService`, `copilotService`, auto-crop + ML model services |
| export | `export/` | `pdfService`, `coverFontService`, `yuketangService`, `obsidianNotesService` + `obsidianPaths`, `notionNotesService` + `notionApi` |
| download | `download/` | `updateDownloadService` |

**Outbound requests.** Every main-process HTTP request goes through `infra/http.ts`: `httpClient` (shared axios instance), `createHttpClient(defaults)`, or `httpFetch` (the fetch API, also handed to the Notion client). ESLint forbids importing axios for values, the global `fetch`, `net.fetch`/`net.request` and `http(s).request/get` anywhere else in main (the two campus probes excepted). Each instance's first interceptor picks the route in `infra/proxyRouting.ts`, from Settings → Network → Proxy: two groups of hosts (`*.yanhekt.cn` + `*.bit.edu.cn`, default **no proxy**; everything else, default **system proxy**), each `direct` / `system` (the OS answer from Electron's `resolveProxy`, then `HTTPS_PROXY`/`NO_PROXY`) / `custom` (one http/https/socks URL). Private and loopback addresses, and any request carrying a `Host` that differs from its URL (an intranet rewrite), always connect directly. axios's own environment proxy is always off (`proxy: false`). `platform/proxyControl.ts` applies the same settings to the Chromium sessions (default, sign-in, Web Capture, Yuketang, Community) with `setProxy`; ffmpeg gets its proxy variables from `childProcessEnv`. The intranet transport sits on top: interceptors it adds run before the route is picked.

IPC lives in `src/main/ipc/`. `registerAllIpcHandlers` fans out to 38 registrars (`authIpc`, `configIpc`, `videoIpc`, `shareIpc`, `driveIpc`, `obsidianNotesIpc`, `notionNotesIpc`, `slideMetadataIpc`, `slideTimelineIpc`, …). Services are injected; IPC modules do not import singletons.

`configIpc` broadcasts the full `AppConfig` after every mutating handler via `config:onUpdate`. `authToken`, `ssoDeviceCookies`, and `notionToken` are **standalone store keys**, not part of `AppConfig` — never broadcast. `ssoDeviceCookies` has no IPC channel (main-only; lets a trusted device skip SMS). `notionToken` is returned only by `notionNotes:getToken`, for the Settings show/hide field; `AppConfig` carries the derived `notionConnected` / `notionWorkspaceName`.

### Renderer (`src/renderer/`)

```
renderer/
├── components/     Vue SFCs grouped by domain (course, video, results, lectures, …)
├── features/       composables + domain state (no SFC)
├── shared/         pipelines, workers, stores, i18n, styles
│   ├── processing/        stage 1 SSIM extraction
│   ├── postProcessing/    stages 1–3b filtering
│   ├── autoCrop/          detector client + in-place cropper
│   ├── mlClassifier/      onnxruntime-web client
│   ├── workers/           *.worker.ts
│   ├── orchestration/     extraction + task state machines
│   ├── services/          configStore, sessionSnapshot, queues, clients
│   └── styles/            theme.css tokens
└── demo/           deletable screenshot add-on
```

**Stores (singletons):**

- `configStore` — reactive `AppConfig`, seeded by `loadConfig()`, kept in sync by `config:onUpdate`. Non-settings code reads it synchronously. Settings composables write through `electronAPI.config`.
- `tabStore` — playback tabs. `activeTabId === null` ⇒ the persistent **Info tab**. Manual tabs cap at `maxManualTabs`; task tabs cap at `parallelTasks`. Inactive playback tabs are **CSS-hidden, never unmounted**.
- `navigationStore` — Info-tab target (browsing, Workspace, Tools, or Settings).
- `rightPanelStore` — `task` | `download` | `notes`. Auto-hidden on Workspace and Tools pages without touching the user's collapse preference. The Notes view is `ExternalNotePanel` for Obsidian and Notion (append queue: `queued` / `appending` / `appended`, pause/resume).

**Layout.** Workspace and Tools pages span the main and right columns: `slides-review` (Slides), `lectures`, `developer` (Settings → General → Developer mode), `webcapture`, and `yuketang`. Browsing, playback and Settings keep the three-column layout.

`courseSelection` is the single entry point for opening a course/stream from anywhere. Settings tabs: General, Image Processing, Download & Playback, Network, AI, Add-ons. `showToolsButton` (default false) controls the Tools group immediately below Workspace; the stored key is unchanged for upgrades.

### Preload namespaces (`window.electronAPI`)

`auth`, `config`, `api`, `intranet`, `localRelay`, `video`, `slideVideo`, `lectures`, `download`, `qtExtractor`, `update`, `extractorHelper`, `slideExtraction`, `dialog`, `powerManagement`, `window`, `shell`, `menu`, `cache`, `app`, `log`, `ai`, `copilot`, `trash`, `crop`, `slideMetadata`, `slideTimeline`, `pdfmaker`, `webCapture`, `yuketang`, `autoCrop`, `mlClassifier`, `cloudNotes`, `obsidianNotes`, `notionNotes`.

Object-valued IPC **must** be JSON-cloned first. See [Gotcha: Vue proxies](#vue-proxies-cannot-cross-structured-clone).

### Shared utilities (`src/shared/`, `@common/*`)

Pure TS, no Node/Electron IO:

- `crypto.ts` — `VIDEO_MAGIC`, `encryptVideoUrl`, `getVideoSignature`, `addSignatureToUrl`, `getClientSignature` (Node `crypto`, not CryptoJS). `authService` still uses CryptoJS for CAS AES — do not unify blindly.
- `apiTypes.ts` — canonical Yanhekt payload models. Both `apiClient.ts` files re-export them. Never redeclare. App-level `Course` stays in `useCourseList.ts`.
- `sanitizeFileName.ts` — **not** interchangeable with `downloadNaming.sanitizeDownloadName` (see [Gotchas](#sanitizers-and-the-__-delimiter)).
- `lectureNaming.ts` / `lectureVideoNaming.ts` — `__c<courseId>s<sessionId>` suffix **after** sanitizing.
- `sidecars/metadata/` + `sidecars/timeline/` — `metadata.json` / `timeline.json` types and pure reducers (`deriveCues`, relink, gaps). Main services own disk.
- `shareLink.ts` / `shareTimeline.ts` — fragment codec. Canonical; `share/` imports this file.
- `shareCreation.ts` builds links from ordered uploaded images and an optional timeline without a Yanhekt note. `notesContent.ts` / `notesTypes.ts` now keep only slide-filename, sharing-bridge and lecture-naming helpers in desktop.
- `onboarding.ts` — versioned wizard catalog (`resolveOnboarding`). `watchNotesProviders.ts` — `obsidian` | `notion`. Config drops the old `cloudWatchSyncEnabled` flag and disables the retired provider on upgrade.
- `recordingProblems.ts` — empty Yanhekt playlist (HTTP 200, no video). `sessionInput.ts` — session id or `…/session/<id>` URL for the Download panel.

### Desktop features a newcomer actually trips on

- **Dual-stream HLS.** `useVideoPlayer` + `useDualStreamPlayer`. Drift sync, one audible stream.
- **Video proxy.** Per-login-token `Map` so two accounts do not clobber one signing session. `getRecordedWithResign` re-signs on a resolved 403. Always strip upstream cache validators and set `Cache-Control: no-store` on proxied m3u8/TS — otherwise Chromium `userData/Cache` fills with hundreds of MB per lecture (HLS.js already buffers in memory).
- **High-speed playback (up to 16×).** hls.js sizes its buffer in *media* seconds, so its 1× targets leave ~2–4 s of wall-clock runway at 16× — less than one segment fetch — and playback runs at the buffer frontier. `features/video/hlsConfig.ts` (`recordedBufferLengths`) re-targets each recorded hls.js instance for the element's rate to about 12 s of wall time, capped at 192 media seconds. When an element stops moving anyway, hls.js reports only a non-fatal `bufferStalledError`; `features/video/playbackWatchdog.ts` polls each playing element and, after 4 s without progress, does what a manual seek does: `startLoad(currentTime)` when nothing is buffered ahead, a +0.1 s nudge when data is there, then `recoverMediaError()` after repeated failures. Both the Yanhekt and Yanhe 2.0 players wire it; the buffer tuning is recorded-only.
- **Prefer anonymous Yanhekt requests** (`preferAnonymousApiRequests`, default false). When on **and** the method opted in, omit `Authorization`. Opted-in: course list/info first hop, public live list, search live, video token. Never anonymous: session **list**, personal lists, subscriptions, `/v1/user`, logout, image upload. `getAvailableSemesters` (`/v1/tag/semester/default`) is always unauth. Full matrix: [§9.3](#93-auth-vs-anonymous).
- **Campus SSO SMS.** `main/platform/campusSso/`. Three outcomes from `loginAndGetToken`: token, failure (`reason`), or `smsChallenge`. Live CAS jar parked in `pendingVerifications.ts` (300s). Captcha is detected, never solved. Browser login is the escape hatch.
- **Multi-account.** Active account = `StoredAccount` whose token matches the standalone `authToken` key. Switching changes `userId` but **not** `isLoggedIn` — surfaces that only watch `isLoggedIn` show stale data. In-flight downloads captured their token at start.
- **Drive (2026-11-20, page removed 2026-11-21).** Drive is now image upload only; Yanhekt notes are gone (the old editor, sync and note export are [retired source](../retired/desktop-yanhekt-drive/README.md)). There is no Drive page, nav item or Settings section; share links live on the Slides folder rows (see `shares` under `metadata.json` below); `cloudShareEmbedTimeline` is a retired key dropped at launch. Slides → Select → **Share Slides** (was Upload to Drive; the word Drive is gone from the UI, code still says `drive`) queues the selected folders (`shared/services/driveUploadQueue.ts`, one folder at a time; main `extraction/driveService.ts` sends three slides at once through `ShareService.uploadImage`), and the Slides footer shows the uploaded count. While uploads are queued or running, the toolbar button becomes **Stop Sharing** (`DriveUploads.cancelAll`). When the queue empties, any folder with slides left behind, or a run stopped by a sign-out (`DriveUploadProgress.error = 'sign-in'`), is reported in one dialog (`describeShareFailures`). The share-link row marks every version **Out of date** when none matches the folder as it is now. An upload's URL is `coss.yanhekt.cn/images/<YYYY>/<M>/<md5 of the bytes>.png`, public and not deletable, so every Share Slides shows that notice first (nothing is remembered), a record is kept only when the URL names the MD5 of the bytes sent, and a slide whose record still matches its file (size + modified time, else MD5) is never sent again. Records live in `metadata.json` version 2 (`drive.files`, below). Folders without `metadata.json` (before 5.0.0, Web Capture) are not recognised and never uploaded. Slides → **Clone Slides from Link** (moved from Lectures 2026-11-21, `components/results/CloneSlidesModal.vue`; any link, a timeline is written when the link carries one) writes `metadata.json` with `extractor: 'share'` and Drive records for slides whose bytes match their URL (PNG downloads are kept byte for byte). IPC: `drive:folders`, `drive:folder`, `drive:upload`, `drive:cancel`, `drive:shortenShare`, `drive:removeShare`, `drive:recordClone` (`driveIpc.ts`, folders limited to `slides_*` directly in the output folder); `cloudNotes:*` stays the Share-only bridge. Drive uploads count as output-folder work.
- **Already-done lectures (issue #45, 2026-11-20).** The course page (single and batch, downloads and Add to Tasks) and the Download panel's session box ask main what a lecture already has (`lectureOutputs:probe`, folders found by their `__c…s…` id block) before queuing (`shared/services/lectureOutputGate.ts`). A finished extraction (metadata records one and the folder has slides) is skipped for tasks and for screen downloads the Qt Extractor will extract; a video without a finished extraction is not downloaded again (the row keeps the file and goes straight to extraction); other downloads skip an existing file. A single lecture asks Skip / Re-extract (Download Again); a batch queues the rest and offers to redo the skipped ones in its summary. Re-extracting moves the old slides folders (with their trash and crop backups) to the system trash first (`lectureOutputs:retire` → `removeFolders`), so the Extractor never appends to an old `timeline.json`; share records follow the lecture to its new folder (held in memory until its first `writeExtraction`), upload records do not. Download Again moves the old file to the system trash. The CLI keeps its own `skipped` / `--force`; Yanhe 2.0 rows and the player's download button are not gated yet.
- **Watch-mode notes.** Settings → Add-ons: `watchNotesEnabled` (off by default) and `watchNotesProvider` (`off` | `obsidian` | `notion`; default `off` since 2026-11-21, so a new install needs no Obsidian or Notion setup). Existing choices of Obsidian or Notion keep their opt-in; a retired Yanhekt choice becomes Off and its opt-in is turned off, not redirected. Onboarding's provider picker offers Off too and skips the provider's own page while Off is chosen. `watchNotesStore` buffers by playback tab until post-processing reports which slides were kept. Pending unverified slides are dropped on stop, clear or tab close. `externalQueueSink` serializes image appends; a failure re-queues and pauses. Notion is pick-mode only. Mutate through the reactive proxy (`state.entries[tabId]`), never a raw local ref.
- **Lectures.** List view = local media and subtitle files plus each session's `slides_*` folder. Library also seeds sessions from `slides_*` folders that parse to courseId+sessionId **and** have `timeline.json`. Offline episode order parses week/day/section out of the title (`parseSessionTitle`), not a string compare. Course page: horizontal episode rail, an About block, and a browser link to the Yanhekt course. Player uses `asmedia://` (HTTP 206 Range). Slides strip: `deriveCues` → seek; the strip's height is a drag handle. **Make Video** (replaced the old compress): for each selected session with a `slides_*` folder that has `timeline.json` and a local screen recording or mic `.aac`, main renders the slides on their timeline with that audio (bundled FFmpeg, x264 VFR + chapters, Opus mono, `@common/slideVideo`) to `<folder>.mp4` beside the folder (type `slides`); the Library plays it in the screen's place when there is no screen recording.
- **Qt extractor.** Optional C++ CLI. Requires `qtExtractor.autoRunAfterDownload` **and** a verified binary. SSIM threshold is frozen on the `DownloadItem` at queue time. Flags: `--json --compatible [--write-timeline if ≥ 2.0.0] --video --output --ssim-threshold --enable-downsampling … --chunk-size 100`. Never `--phash-*` / `--ml-classify` / `--jpeg-quality` (post-processing is ours). `--compatible` emits `Slide_*.png`. Host stamps `kind: "recorded"` after success.
- **Queues are reload-volatile.** `DownloadService.items` / `PostProcessingService.jobs` die on renderer reload **by design**. Do not add persistence without an explicit request. The Download panel can also enqueue from a session id or a Yanhekt session URL (`useSessionIdDownload` → `getSessionDownloadInfo`: session detail by id, then `/v1/video`). It does not walk the session list.
- **Cache management.** Settings → General is **manual only**. `session.clearCache()` + `clearCodeCaches({})`; do not raw-unlink `Cache/` while Chromium is running. Clear Cache also calls `clearLogFiles()` (the stream is open). Factory reset skips `<userData>/logs` for the same reason. Never delete `userData/models` or `config.json` from the ordinary clear path.
- **Onboarding.** `resolveOnboarding` in `@common/onboarding`. Catalog: `legal` (`since: 5.1.0`, `always: true` — leads every run, and only triggers What's New by itself when its `since` is new), then `output` (`5.0.0`), `connection` (`5.3.0`, moved from `5.0.0` so users from before Automatic are offered it), `audio` / `ai` (`5.0.0`), `courseSync` (`5.3.0`; asked before sign-in because the first sync after signing in writes the course notes), `signIn` (`5.0.0`), then `done`. A user who finished on 5.1.0–5.2.3 therefore sees the legal notice, Connection and Course Sync. Watch-notes providers are set in Settings → Add-ons, not in onboarding. Completing or skipping stamps `lastOnboardingVersion` to `app.getVersion()`. Do not backfill that key in `migrateOnboardingFlag()`.
- **App updates.** `updateIpc` reads the latest GitHub release (direct, then `gh-proxy.org`). Every release asset has an ed25519 `<file>.sig` from `scripts/update-signing.mjs`: the release workflow signs the Windows, Linux and macOS files with the `AUTOSLIDES_UPDATE_SIGNING_KEY` secret (`~/.config/autoslides/update-signing-key.pem` holds a copy for `npm run sign:update`). The app checks name, size and SHA-256 against `download/updateSigningKeys.json` after the download and again right before opening the file, so a mirror cannot hand over a different file. A new key goes into that JSON one release *before* it signs anything; never drop the old key in the same release. **Windows** updates in place through electron-updater (`download/windowsAutoUpdater.ts`) when the release has `latest.yml` and a signed `.exe`: the feed is that release's folder on GitHub or the proxy, the ed25519 check runs through `verifyUpdateCodeSignature` (the userData updater config names a placeholder publisher so the hook is called), and the silent installer runs from the app's `quit` event into the current install folder. **macOS** updates in place through Sparkle 2 (`download/macSparkleUpdater.ts`) when the release has `appcast.xml`: the feed is that release's `appcast.xml` on GitHub or the proxy, and it names the DMG and `.delta` files relative to itself. Sparkle checks each archive's EdDSA signature against `SUPublicEDKey` (the first key in `updateSigningKeys.json`, written into Info.plist by `forge.config.ts`) and needs the new app's ad-hoc signature only to be valid, not to match. `native/sparkle-bridge/sparkle_bridge.mm` is a Sparkle user driver that reports to the main process, so Sparkle shows no windows of its own; `scripts/sparkle.mjs` pins Sparkle, compiles the bridge with clang against Node's N-API headers, and writes the appcast (release.yml makes deltas from up to three earlier releases that ship Sparkle). Both platforms share `download/inPlaceUpdater.ts`. `.deb`, AppImage and older releases keep download-and-open. electron-builder writes `latest.yml` / `.blockmap` only because `publish` names a generic target; `--publish never` keeps it from uploading.

### 5.1 Dependency rules

**Main process**

```
infra/          ← nothing internal
platform/       ← infra/
video/          ← infra/, platform/
extraction/     ← infra/, platform/
ai/             ← infra/, platform/
export/         ← infra/, platform/
download/       ← infra/, platform/
```

**Renderer**

```
shared/workers/             ← no internal deps
shared/processing/          ← shared/workers/
shared/postProcessing/      ← shared/workers/
shared/autoCrop/            ← shared/workers/
shared/services/            ← no internal deps
shared/orchestration/       ← shared/services/

features/<any>/             ← shared/<any>/
features/video/             ← features/course/          (Course type — whitelisted)
features/download/          ← features/video/, course/, ai/
features/settings/          ← features/platform/, ai/
features/cloudNotes/        ← features/course/          (tabStore)
features/lectures/          ← features/course/, video/
```

### Source tree (`autoslides/src/`)

```
src/
├── main.ts | renderer.ts | guestCapturePreload.ts | guestSsoPreload.ts | guestMenuPreload.ts | App.vue
├── main/           ai/ demo/ download/ export/ extraction/ infra/ ipc/ platform/ video/
├── preload/        electronApi.ts + domain modules + index.ts
├── renderer/       components/ demo/ features/ shared/
└── shared/         sidecars/ + crypto, apiTypes, shareLink, notes*, lectureNaming, …
```

### UI / logging (desktop)

Theme is **ink on paper** (`renderer/shared/styles/theme.css`). Chrome is warm paper + near-black ink; `--accent` **is** the ink. Hue is allowed in three roles only: `--control-accent` (checkbox/progress/links — never a button fill), status (`--danger` / `--success` / `--warning`), and `--illustration-accent` on the Home drawing. **No accent bars** (thick colored `border-left`). No per-component dark-mode media queries — `theme.css` swaps via `prefers-color-scheme`. JS that must re-read a token uses `onColorSchemeChange()` from `@shared/utils/prefersDark`.

Logging: `createLogger(namespace)` (`@main/infra/logger` / `@shared/utils/logger`). Console: `debug`/`info` are dev-only (main also gates on `!app.isPackaged`); `warn`/`error` always emit. `no-console` is ESLint-enforced. Disk: `<userData>/logs/autoslides.log` (`logFile.ts`), 5 MB × 3. `warn`/`error` always, `debug`/`info` only while Developer mode is on. Renderer lines go through `log:write` as a string (`@common/logFormat` redacts 32-hex tokens, Bearer/cookie/password). Settings → General → Developer Mode shows the path; `app:openLogFolder` opens it. Do not `rm` the directory while the stream is open.

---

## 6. `web/` — browser client

Tracked layout is the honest public Worker: what a third-party clone would deploy.

```
web/
├── src/                    Worker (Hono)
│   ├── index.ts            finalizeApp(createApp())
│   ├── app.ts              createApp() mounts routes; finalizeApp() is LAST
│   ├── env.ts              Env bindings
│   ├── lib/                yanhekt.ts, campusSso.ts, resumeSeal.ts, relayPolicy.ts
│   └── routes/             yanhektProxy, login, relayProxy, config, aiProxy, shareProxy
├── frontend/               Vue 3 SPA (Vite)
│   └── src/                App.vue, router/, stores/, composables/, lib/, workers/, demo/
├── wrangler.example.jsonc
├── vite.config.ts | vite.demo.config.ts
└── README.md
```

### Commands

```bash
cd web
cp wrangler.example.jsonc wrangler.jsonc
npm run cf-typegen          # worker-configuration.d.ts (gitignored)
npm run build               # Vite → dist/, THEN dist/demo/ (order matters)
npm run dev                 # wrangler dev :8787, serves dist/
npm run dev:web             # Vite :5173, proxies /api /playlist /segment → :8787
npm run demo                # static /demo/ only
npm run typecheck && npm run typecheck:web && npm test
npm run deploy              # build + wrangler deploy
```

`npm run build` must run before `wrangler dev` / `deploy` — assets.directory is `./dist`. The root Vite build **empties** `dist/`; the demo build must run second.

### Worker lifecycle

`createApp()` mounts CORS on `/api/*` and the real routes. `finalizeApp(app)` registers the JSON 404 for leftover `/api/*` and the `ASSETS.fetch` SPA fallback. **Always register finalize last** — Hono resolves to the first matching handler, so a catch-all registered too early shadows everything after it.

`src/index.ts` exports `default finalizeApp(createApp<Env>())`.

### Routes

| Path | Module | Notes |
|---|---|---|
| `GET /api/config` | `routes/config.ts` | `{ relay, network: { asn, onAllowlist } }`, `Cache-Control: no-store` |
| `/api/yanhekt/*` | `routes/yanhektProxy.ts` | Allowlisted proxy to `cbiz.yanhekt.cn` |
| `GET /api/yanhe2/*` | `routes/yanhe2Proxy.ts` | Allowlisted proxy to `aita.yanhekt.cn` (Yanhe 2.0), table in `lib/yanhe2Endpoints.ts` (exact paths, each marked read or write). The browser's aita JWT is the Bearer (JWT shape checked, else 403 before upstream) and always forwarded; redirects are not followed (a 3xx becomes 502), no cookies |
| `POST /api/login` | `routes/login.ts` | Password CAS. 200 `signed_in` (token + profile), **202** `sms_required`, or `failed`; types in `web/shared/login.ts` |
| `POST /api/login/sms` | `routes/login.ts` | Sealed resume + code |
| `/api/ai/*` | `routes/aiProxy.ts` | Proxies to `AI_ORIGIN`; `User-Agent: AutoSlides/web`. Unset → 503 |
| `GET /api/share/get?id=` | `routes/shareProxy.ts` | `SHARE` service binding. Unset → 503 |
| `GET /api/index/search`, `/api/index/courses/{id}/sessions`, `/api/index/terms` | `routes/indexProxy.ts` | The Index API (`share/docs/api.md`) over the same `SHARE` binding; query passed through. Unset → 503 |
| `GET /playlist`, `GET /segment` | `routes/relayProxy.ts` | Same pathnames as `relay/`, so rewritten m3u8 stays coherent |

Login routes sit **outside** the Yanhekt Bearer gate.

### Yanhekt proxy auth split

Every SPA request to `/api/yanhekt/*` must send `Authorization: Bearer <32-hex>`. Missing/malformed **403s before any upstream fetch** (`LOGIN_TOKEN_RE = /^[0-9a-f]{32}$/i`) — the Worker is not an open proxy.

When forwarding to cbiz:

- **Omit** the user Bearer on anonymous-safe GETs: `/v2/course/list`, `/v1/course`, `/v1/live`, `/v1/course/session`, `/v1/tag/semester/default`, `/v2/live/list` except `user_relationship_type=1`. `/v1/course` and `/v1/live` match **exactly**, not by prefix, so a subpath cannot inherit the omit.
- **Keep** it for session list, personal lists, subscriptions, notes, `/v1/user`, logout, MinIO.

The SPA still sends a token on `getAvailableSemesters`; the Worker strips it upstream. Query strings are forwarded **verbatim** (PHP-style `semesters[]=`). Non-GET bodies stream as raw `ArrayBuffer` with the incoming `Content-Type` (MinIO multipart).

Allowlist is prefix-match for GET, **exact** match for writes.

### Relay policy

`src/lib/relayPolicy.ts` → `resolveRelayPolicy(env)`:

| Vars | Mode | Browser streams from | Worker's `/playlist`+`/segment` |
|---|---|---|---|
| `RELAY_PUBLIC_ORIGIN` set, `ALLOW_OFFCAMPUS_RELAY` not `"true"` | **`direct`** (production default) | that origin | **403** |
| `ALLOW_OFFCAMPUS_RELAY: "true"` | **`binding`** | this origin | forwarded over `RELAY` binding |
| neither set | **`binding`** | this origin | forwarded (a clone has nowhere else to send the browser) |

Worker-to-Worker hops never meet the relay's campus-ASN edge — that is why `direct` exists. `GET /api/config` publishes the mode + origin + `request.cf.asn`. The SPA caches it in `runtimeConfigStore` (memory only) and `useVideoPlayer` awaits it before building recorded URLs.

On any network-type HLS error in `direct` mode the SPA probes `relay`'s `/cf.txt` (credential-less). A definite block sets `errorKind: 'relay_offcampus'` and **stops the retry ladder**. A challenged relay fails hls.js's manifest XHR opaquely (no status — challenge pages lack CORS), and `hls.startLoad()` cannot retry a manifest that never loaded: `retryNetworkLoad` in `useVideoErrorRecovery.ts` re-issues `loadSource(hls.url)` for manifest failures. That fix is a drift group with desktop.

`CAMPUS_ASNS` in `relayPolicy.ts` (`4134`, `4847`, `23910`) is informational for the config payload, not the actual WAF.

### SSO resume seal

A Worker cannot park a half-finished CAS flow. `/api/login` answers **202** `sms_required` with an AES-GCM-sealed bag (cookies + 2FA context, 300s, nonce-bound) that the SPA posts to `/api/login/sms`.

- Sealing needs `SSO_RESUME_KEY` (`vars` in the gitignored wrangler file). **Unset is supported**: second-factor accounts degrade to the token-paste error, so a clone still deploys.
- The resume token is a **session secret**: memory-only in `authStore`, never `localStorage`.
- The long-lived `deviceKeepsake` **is** persisted (it only makes CAS skip a second factor).
- RSA step needs PKCS#1 v1.5 → `nodejs_compat` + `node:crypto`.

### Frontend

Mirrors the Electron **shell** (left navigator, no right panel) and playback. Vue Router **history** mode in production (`frontend/src/router/`). Routes include `/`, `/live`, `/recorded/:courseId?`, `/search`, `/slides/:folderName?`, `/notes/:noteId?`, `/settings`, `/login`, `/player/live|recorded/...`, plus `/terms` `/privacy` `/disclosure`. SPA fallback is on the Worker asset side (`not_found_handling: "single-page-application"`).

Sign-in can connect Yanhekt and Yanhe 2.0 at once (combined CAS sign-in or the bookmarklet). The browser keeps both sessions; Yanhe 2.0 requests go through `/api/yanhe2/*`. With it the web adds earlier-term enrolled courses, bookmark sync for Subscribed, and on recorded lectures Server Slides (with Post-process and Save) and Server Transcript with captions.

Recorded playback goes through the relay as above; live uses raw CDN URLs. Safari/iOS falls back to **native HLS** (`canPlayType("application/vnd.apple.mpegurl")`) — Electron never needed that.

Slide extraction is the same SSIM pipeline in Web Workers; pixels live in IndexedDB (`frontend/src/lib/slideStore.ts`). **Never re-`put` a `Blob`** — WebKit detaches it; later reads throw `NotFoundError` / `WebKitBlobResource error 1`. Store `ArrayBuffer`; rebuild a short-lived `Blob` on read. `SlideRecord.aiDecision` persists phase-3 verdicts so re-runs skip already-judged files.

Post-processing on web: same phases; auto-crop + 3b are **hardcoded on** when AI filtering is enabled (no web toggles). Phase-3 builtin AI is same-origin `POST /api/ai/chat/completions`. Copilot/custom still call those hosts from the browser (CORS-open).

Web Notes keeps ordinary Yanhekt note and folder CRUD, search, PDF/Markdown export, and image sharing. It does not create, rename, or delete old groups on upgrade. The editor still sends content saves to Yanhekt and offers a retry if a save fails. The playback extraction toggle starts immediately with the configured AI settings; capture and post-processing never write notes. Manual image inserts still use MinIO; the public-storage notice is dismissible for one Notes visit, not persisted. Image share links are built from existing note images, with legacy timeline support (§10.4).

PDF bookmarks use UTF-16 hex outlines so CJK folder names need no embedded font; body CJK still needs standalone TTF (not `.ttc` / CFF). See `frontend/public/fonts/README.md`.

### Demo at `/demo/`

A **second** static build of the same frontend (`vite.demo.config.ts` → `dist/demo`), run after the main build. Compile-time `__DEMO__` switches the router to **hash** history — Workers' SPA fallback would otherwise serve the **root** `index.html` for `/demo/live`. `demo/isolateStorage.ts` swaps `localStorage` for an in-memory copy and suffixes every IndexedDB name `-demo` (same origin as the real app). `demo/main.ts` must run **before** `main.ts` is evaluated: stores read `localStorage` at import time. The demo makes no API request: `demo/transport.ts` answers every `/api/*` path (Yanhe 2.0 data in `demo/demoYanhe2.ts`) and 404s the rest. What `fetch` never sees goes through the slots in `lib/demoRegistry.ts`. Deleting `frontend/src/demo/` + `vite.demo.config.ts` leaves a fully real app.

### Tests

Worker tests (`npm test`): `resumeSeal` round-trip/expiry/tamper; Yanhekt golden signature; `/api/yanhekt` gate + allowlist + anonymous omit (`createApp().request` + stubbed `fetch`); relay policy 403-vs-binding.

### Differences vs desktop (the ones that cause bugs)

1. No right panel, no task/download queues, no download-by-session-id row, no local filesystem, no Qt extractor, no Lectures compress, no Web Capture or Yuketang tools, no Watch Notes, no persistent log file, no local ONNX ML (LLM only).
2. Native HLS on Safari/iOS.
3. `String()` at every Yanhekt id boundary.
4. Notes is web-only; Pinned vs Subscribed is intentional.
5. IndexedDB ArrayBuffer rule.
6. Two-request SMS instead of a parked cookie jar.
7. Recorded playback is a policy, not a localhost port.

---

## 7. `share/` — viewer and Index API

```
share/
├── src/                    v1 viewer (React) + Worker entry
│   ├── worker.ts           routing, v1 APIs, short-link shell, /v2 → 503, / placeholder
│   ├── api/                Index API: router + data-version cache, search (D1), params, ranking
│   ├── lib/yanhekt.ts      anonymous course/session client (v1 meta)
│   ├── lib/runtime.ts      KV helpers, Cache-API wrapper, D1 type shims
│   └── resolver.ts         COSS ListObjectsV2 → full image URLs
├── demo/                   viewer demo (/demo/v1/)
├── docs/api.md             Index API contract
├── wrangler.example.jsonc
└── README.md
```

| Surface | Vite config | Output | Role |
|---|---|---|---|
| v1 viewer | `vite.config.ts` (`base: '/v1/'`) | `dist/v1/` | Decode `#fragment` or `/v1/s/<id>`, render slides, ZIP/PDF/timeline download |
| Demo | `vite.demo-v1.config.ts` | `dist/demo/v1/` | Screenshot / public demo |

The build also copies `public/` to `dist/` so `/favicon.*` resolves at the root. Static assets are served by Cloudflare's asset layer **without invoking the Worker**. The Worker runs only for APIs and short-link shells. There is no root page yet: `/` answers a 503 placeholder until the new Index site exists.

### Commands

```bash
cd share
cp wrangler.example.jsonc wrangler.jsonc   # SHARE_KV id, yanhekt-index D1 id, domain
npm run build               # clean + viewer + root favicons + demo
npm run preview             # wrangler dev
npm run typecheck && npm test
npm run deploy
```

### v1 APIs (`src/worker.ts`)

| Method | Path | Behaviour |
|---|---|---|
| `POST` | `/v1/api/shorten` | `{ fragment }` → KV short id. Max 8192 bytes. Must `decodeSharePayload`. |
| `GET` | `/v1/api/get?id=` | `{ fragment, meta }` |
| `GET` | `/v1/api/meta?courseId=&sessionId=` | `{ ok, meta }`, Cache-API 3600s |
| `GET` | `/v1/s/<id>` | Serve the v1 SPA shell via `ASSETS` |

Long `/v1/#…` links decode **locally** then call `/v1/api/meta` once. Both APIs get metadata from Yanhekt. When the Index stands in for an unavailable course and Yanhekt supplied no session title, the Worker uses `第N次课` if the session is in that course's indexed list. `N` is its 1-based position in ascending session ID order, not an official title or week number.

### Index API (`src/api/`)

Contract: [`share/docs/api.md`](../share/docs/api.md). Read-only, no auth; the zone's WAF challenges off-campus clients.

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/search?q=…&term=…` | Course search over D1 `yanhekt-index` in exactly one term (`2026-2027-1`; several refused). `term` may be left out only when `q` is a course id, course link or registrar code; then only that identifier is looked up. `q` required (2–64 chars, ≤ 6 words, AND). Returns ids, name, registrar `number`, teachers, session count; best 200, no paging. No college, level, category or English-name data (left out of D1 on purpose). |
| `GET` | `/api/courses/{id}/sessions` | The course's session ids; clients read each session from Yanhekt. |
| any | `/api/*` else | 404 JSON |
| any | `/v2/api/*` | 410 `{ error: 'retired' }` |

- **The D1 layout is the indexer's** (`indexer/src/d1model.ts`, version 3): a slim projection of the local crawl database, not a copy, sized for D1's free plan (500 MB, 100k rows written / 5M read per day). `courses` carries each course's `session_ids`; there is no sessions table. The Worker never writes it. `src/api/testDb.ts` seeds an in-memory `node:sqlite` through the indexer's own upload statements (byte-identical copy in `share/src/indexer/`), so a layout change breaks share's tests.
- **Search never scans a table, and reads one term.** `course_grams` (`term`, `gram`, `course_id`; primary key in that order, `WITHOUT ROWID`) holds CJK 2-character pieces of course and teacher names and `w:` + other words of them per term, plus `n:` + registrar code under the empty term. Both sides split text with `indexer/src/grams.ts` (share keeps a byte-identical copy in `src/indexer/`, enforced by the drift check); a search word is looked up by non-overlapping pieces (`大学物理` → `大学`, `物理`). Round 1: one batch reading at most 33 entries per key, plus the whole query as registrar code or course id. Round 2: the smallest complete key's courses by id; only if every key is common, an `INTERSECT` of all keys in D1.
- **Verification mirrors the grams** (`searchRank.ts` `scoreWord`): CJK word → name/teacher contains; other word → a word of name/teacher starts with it; 1-character words and English filler words only narrow; word matches count only in the searched term. A query that is a course's whole registrar code (`number`, = Yanhe 2.0 `kcwybm`) or its id matches in any term; keep `number` in D1, it is how courses are matched between cbiz and aita for terms cbiz's own search no longer lists.
- **Cache until the next upload.** Each upload writes `meta.data`; the router reads it at most once a minute per instance and puts it in every Cache API key (edge TTL a week), so cached answers stay valid until data changes. Browser `max-age=300`.
- **D1 allows 100 bound parameters per query.** Id lists are passed as one JSON string and read with `json_each(?)`.
- **Terms are ours**: `courses.term` (`2026-2027-1`) is computed by the indexer from `school_year` + `semester`, never Yanhekt semester tag ids. Teachers are names only in D1 (no titles, no staff numbers).

### Images

The viewer lists the public COSS bucket directly from the browser with anonymous S3 ListObjectsV2. If a folder has only one distinct slide hash, it requests `prefix=YYYY/M/<shortHash>&max-keys=1` (S3 matches the full object key); folders with several hashes share a paginated `prefix=YYYY/M/` listing. That choice is made in the shared `resolveShareImages` (drift group `shareResolve`), which hands each lister the folder's one hash, so the viewer, the web player and the desktop's Clone Slides from Link request the same way; it then matches `payload.h` short hashes to full keys. Images are world-readable — the product discloses this.

### Tests

`src/api/searchParams.test.ts` (validation, normalization, cache key), `src/api/search.test.ts` (matching, term scoping, ranking, result shape, rarest-key path vs intersection, rows read, session lists, against in-memory `node:sqlite` seeded through the indexer's upload statements), `src/worker.test.ts` (routing: `/v2` 503, `/` placeholder, `/api` errors, data-version cache).

---

## 8. `relay/` — recorded HLS proxy

Cloud port of `autoslides/src/main/video/videoProxyService.ts`. **Recorded VOD only** (`cvideo.yanhekt.cn`). Live uses IP failover on the clients and is out of scope.

Internal Worker/package name is still **`yanhekt-proxy`** (the directory was renamed from `yanhekt-proxy/` → `relay/`). Web's service binding must use that name.

```
relay/
├── src/index.ts         routes, cache, rewrite, 403 retry
├── src/yanhekt.ts       signMediaUrl / getClientSignature
├── src/md5.ts           pure-JS MD5 (Workers have no MD5)
├── src/*.test.ts
├── public/              index.html test player, cf.txt, _headers
└── wrangler.example.jsonc
```

No D1, no KV. State is Cache API + in-isolate `inflight` coalescing.

### Commands

```bash
cd relay
cp wrangler.example.jsonc wrangler.jsonc
npm run dev          # :8787
npm run typecheck && npm test
npm run deploy
```

### Routes

| Path | Cost | Behaviour |
|---|---|---|
| `GET /` | asset, 0 Worker | Test player |
| `GET /cf.txt` | asset, 0 Worker | Body `ok\n`. CORS `*` + `Access-Control-Expose-Headers: x-client-asn` via `public/_headers` |
| `GET /playlist?u=&t=` | Worker | Fetch+sign m3u8, rewrite child URLs onto this origin |
| `GET /segment?u=&t=` | Worker | Fetch+sign media; Range passthrough |

`/cf.txt` is a **reachability beacon**. The web client fetches it credential-less when recorded playback fails. A WAF challenge page carries no CORS headers, so the fetch rejects — that is how “blocked” is distinguished from a media error.

### Gates (before cache or upstream)

1. `t` must match `/^[0-9a-f]{32}$/i` → else **403** `Invalid login token`. Junk must not ride the shared cache.
2. `u` host must be `yanhekt.cn` or `*.yanhekt.cn` → else **403** (open-proxy guard).

`t=` is a **format gate**, not forwarded to Yanhekt. It is rewritten into every playlist URL so later `/segment` hits keep the same check. Treat generated URLs as secrets: any well-formed 32-hex `t=` can use the shared cache + anonymous video token.

`&nocache=1` bypasses VOD cache read **and** write; `/playlist` injects it into child URLs.

### Shared anonymous video token

`GET https://cbiz.yanhekt.cn/v1/auth/video/token?id=0` with client signature headers and **no** user Bearer. Cached under a synthetic key with TTL = Yanhekt expiry minus 30s (floor 60s). Concurrent mints in one isolate share one Promise.

### Shared VOD cache

Recorded content is token-independent and immutable. Cache keys are `md5(upstream URL)` only (playlists and full **200** segment bodies), TTL 6h, per-PoP best-effort. Segment responses `tee()` one branch to the client and one into cache (`waitUntil`). Range misses that upstream as 206 are **not** cached (Cache API rejects 206).

### 403 retry

Up to **3** attempts: invalidate cached token, re-mint, re-sign, retry. Surface 403 only after that.

### Tests

`yanhekt.test.ts` — golden magic / client signature / path hash / `signMediaUrl`. `index.test.ts` — stubbed `caches` + `fetch`: token gate, host filter, 403 re-mint, `nocache`, cache hit, `rewriteM3u8` including `#EXT-X-KEY`.

---

## 9. Yanhekt API

Yanhekt (`yanhekt.cn`) is the campus lecture platform every package talks to. This section is the contract: hosts, headers, which calls need a login token, and the JSON shapes we actually read. Examples below use a fictional course **70101** / session **850101** (泛函分析, Functional Analysis, 2025–2026 第一学期) unless noted. Course titles, teacher names, ids, rooms and recording paths in the examples are made up; field names, shapes and codes are as observed. Personal fields (`badge`, `nickname`, `phone`, note titles, enrolled-only lists) are redacted.

This section covers `www.yanhekt.cn` / `cbiz.yanhekt.cn` only. Yanhe 2.0 (`aita.yanhekt.cn`) is a separate API with its own ids, sign-in, envelopes and media signing; its contract, including how its courses and sessions map onto the cbiz ids below, is in [Yanhe 2.0 (`aita.yanhekt.cn`)](aita-yanhekt.md).

Unless noted otherwise, write request bodies come from our clients and were not live-tested.

This section covers only what AutoSlides calls. The rest of what the official web app calls (about 50 more cbiz paths, its AI assistant API and its telemetry), read from its front-end bundle and not live-tested, is in [`yanhekt-www-endpoints.md`](yanhekt-www-endpoints.md).

### 9.1 Hosts and envelope

| Host | Role |
|---|---|
| `cbiz.yanhekt.cn` | Business REST (`/v1`, `/v2`) |
| `cvideo.yanhekt.cn` | Recorded HLS (`.m3u8` / `.ts`) |
| `clive8.yanhekt.cn` … `clive15.yanhekt.cn` | Live HLS (unsigned, CORS-open) |
| `coss.yanhekt.cn` | Public MinIO/COS (`/images/…`). On campus it resolves to the cbiz addresses; the desktop routes its listing and image downloads over the intranet like the API |
| `www.yanhekt.cn` | Official SPA. **Spoof this Origin** on server-side cbiz calls |
| `sso.bit.edu.cn` | Campus CAS (login only; not Yanhekt) |
| `aita.yanhekt.cn` | Yanhe 2.0: a separate API, sign-in and `/play/` signing scheme. See [`aita-yanhekt.md`](aita-yanhekt.md) |

Almost every cbiz response is:

```json
{ "code": 0, "message": "", "data": {} }
```

`code` is a number **or** a numeric string (`0` / `"0"`). Success is `code === 0 || String(code) === "0"`. HTTP status is **200 even on auth failure** — do not key off status. Strict-auth failures may also set `displayable` and `module` (e.g. `/v1/user` after logout: `"displayable": true, "module": "user_regular_runtime", "data": []`). `displayable: false` means `message` is not meant for end users. The desktop maps failed envelopes in one place, `autoslides/src/main/platform/cbizEnvelope.ts`: it words `13001001` and `99151011` itself, and any other code shows as `API error: <message> (code: <code>)`.

| `code` | Meaning (observed / handled) |
|---|---|
| `0` | OK. Some gated GETs still return this with `data: []` (see [§9.3](#93-auth-vs-anonymous)) |
| `61101113` | `用户未登录` — no/invalid Bearer on a strict-auth endpoint |
| `61101114` | `系统繁忙` — observed from a **non-existent** route, e.g. any `/v3/*` twin of these endpoints. Treat as "route does not exist" |
| `12131112` | `service runtime exception` — `/v1/live/list?user_relationship_type=1` with no/invalid Bearer (the v2 twin is silent-empty instead) |
| `12131113` | `/v1/live/list?status=0` (ended filter) — rejected; the public lists hold no ended rows anyway ([§9.5.1](#9x-v1-twins-of-the-v2-endpoints)) |
| `12111010` | Course not found (`GET /v1/course`) |
| `13001001` | Auth failed (desktop error map) |
| `99151011` | `failed to invoke service` — Yanhekt's gateway could not reach the backend (`displayable: false`, `module: "frame_client_request"`, `data: []`). Transient, not tied to one route; seen on `/v2/course/private/list`. Shown as "Remote server error or is temporarily down, please try again later" |

`data` is **not** always an object:

- Laravel paginator: `{ current_page, data: [...], last_page, per_page, total, … }` (`/v2/course/list`, public `/v2/live/list`, `/v1/note/list`, …).
- Bare array: authenticated session list (`/v1/course/session/list`, [§9.5.1](#9x-v1-twins-of-the-v2-endpoints)), `/v1/note/group/list`, `/v1/tag/list`.
- Single tag row: `/v1/tag/semester/default`.
- Silent empty array **and** `code: 0`: unauth session list, unauth personal live, unauth private course list.
- Single object: `/v1/course`, `/v1/course/session`, `/v1/video`, `/v1/user`, `/v1/auth/video/token`.

Ids arrive as **JSON numbers**. Normalise with `String(...)` at router / `Map` / share-payload boundaries.

### 9.2 Headers and signatures

Server-side callers (Electron main, `web/` Worker, `share/`, `relay/`) send:

```http
Origin: https://www.yanhekt.cn
Referer: https://www.yanhekt.cn/
Xdomain-Client: web_user
Xclient-Version: v1
Xclient-Signature: 72b77856f6df3f563ab6e658631cac3d
Xclient-Timestamp: <unix seconds>
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) … Chrome/140.0.0.0 Safari/537.3
Authorization: Bearer <32-hex login token>   # omit on anonymous-ok GETs
```

`Xclient-Signature` is the constant `md5(VIDEO_MAGIC + "_v1_undefined")` with `VIDEO_MAGIC = 1138b69dfef641d9d7ba49137d2d4875`. The suffix `"undefined"` is a literal, not a missing value. Golden tests pin `72b77856f6df3f563ab6e658631cac3d`. It does **not** incorporate the path, body, token, or timestamp.

For public course/session/list/video **metadata** GETs, live probes show the signature is cosmetic: the headers that actually matter are **`Xdomain-Client: web_user`** plus **`Origin: https://www.yanhekt.cn`** (or that Referer). We still send the full set so we match the official SPA and the authenticated routes.

**Browser on `learn.ruc.edu.kg` cannot call cbiz.** A foreign Origin is HTTP **403** at the edge (not merely missing CORS). `web/src/routes/yanhektProxy.ts` spoofs the official Origin. The SPA must still send `Authorization: Bearer <32-hex>` on every `/api/yanhekt/*` request (malformed → 403 **before** upstream) so the Worker is not an open proxy; the Worker then **strips** Bearer on anonymous-ok GETs.

Notes (`/v1/note*`) and MinIO only require `Authorization` + `Xdomain-Client: web_user` + official Origin; desktop `ShareService` does not send `Xclient-*` for MinIO.

CDN signing is a **different** scheme — [§9.6](#96-recorded-vod-and-the-cdn). CDN requests never send the user Bearer.

### 9.3 Auth vs anonymous

A 32-hex **login token** comes from campus CAS ([§9.8](#98-campus-cas)). It is not a JWT we parse.

Two failure modes when Bearer is missing:

1. **Strict** — `code: 61101113`, `message: "用户未登录"`.
2. **Silent empty** — `code: 0` and `data: []` (the official UI shows “请登录后再次尝试” for session list). A bogus Bearer does **not** unlock these.

| Endpoint | Unauth (no Bearer) | Auth |
|---|---|---|
| `GET /v2/course/list` | Full catalog page | Same |
| `GET /v1/course?id=` | Full course detail | Same + `user_mapping_type` may change (`0` → `2` on the probe) |
| `GET /v1/course/session?session_id=` | Full session + nested `course` + historical `live` + `video_ids`. `user_progress: []` | Same public fields. Still **no** `videos[]`. `user_progress` is a **watch-history object** if this account has played the session, else still `[]`. Desktop reads it via `getSessionProgress`; the web Worker keeps the Bearer on this hop for the same reason — **never anonymous** |
| `GET /v1/tag/semester/default` | Current term's tag row | Same |
| `GET /v2/live/list` (no `user_relationship_type`, or `=0`) | Public catalog | Same |
| `GET /v2/live/list?keyword=` | Public search | Same |
| `GET /v1/live?id=&with_session=true&with_course=true` | Full broadcast detail | Same |
| `GET /v1/video?id=` | VOD URLs + duration | Same |
| `GET /v1/auth/video/token?id=0` | 16-char token, TTL **600s** | Same |
| `GET /v2/course/session/list?course_id=` | `code: 0`, `data: []` | Only the desktop app's fallback for an empty `/v1` list — see [v1 twins](#9x-v1-twins-of-the-v2-endpoints) |
| `GET /v2/live/list?user_relationship_type=1` | `code: 0`, `data: []` (bare array) | Paginated personal lives. `/v1` twin: unauth is `12131112`, not silent-empty |
| `GET /v2/course/private/list?…` | `code: 0`, `data: []` (bare array) | Paginated enrolled courses (v2 currently returns a **subset**). `/v1` twin is richer and complete, but unauth is strict `61101113`, not silent-empty |
| `GET /v1/user` | `61101113` | Profile |
| `GET /v1/course/subscription/list` | `61101113` | Paginated subscriptions |
| `GET /v1/note/list`, `GET /v1/note`, `GET /v1/note/group/list` | `61101113` | Account notes |
| `GET /v1/cas/logout` | n/a | Best-effort revoke |
| `PUT /v1/course/session/user/progress` | (not probed unauth) | Official SPA heartbeat. Desktop sends it while a *watched* recording plays (`reportSessionProgress`), gated on the resume settings |
| `POST/PUT/DELETE` notes, subscribe, MinIO | Auth required (from our clients) | — |

**Desktop** (`preferAnonymousApiRequests`, default **false**): when the flag is on **and** the method opted in, omit `Authorization`. Opted-in: course list, `/v1/course` first hop, public live list, live search, video token. Always unauth: `getAvailableSemesters`. Never anonymous: session **list**, personal lists, subscriptions, `/v1/user`, logout, image upload.

**Web Worker** strips Bearer upstream for: `GET /v1/tag/semester/default`, `GET /v2/course/list`, exact `GET /v1/course`, exact `GET /v1/live`, `GET /v1/course/session`, `GET /v2/live/list` when `user_relationship_type !== "1"`. Prefix matching on GET would otherwise treat `/v1/course/subscription/list` as anonymous — the omit list uses **exact** `/v1/course` so subscription stays authenticated.

**Share** never sends a user Bearer. **Relay** never sends one; it mints the anonymous video token.

Auth protects **discovery** (enumerate sessions of a course, personal catalogs, notes) and account APIs. It does **not** protect VOD once `session_id` or `video_id` is known ([§9.6](#96-recorded-vod-and-the-cdn)).

### 9.4 Identity

Four id namespaces. Do not mix them.

| Id | What it is | Example (泛函分析) |
|---|---|---|
| **course** | Offering in a term (`/v1/course?id=`, `/v2/course/list`) | `70101` |
| **session** | One calendar slot of that course (`/v1/course/session?session_id=`) | `850101` |
| **live / broadcast** | One live capture of a session (`/v2/live/list` row `id`; nested `live.id`) | `650101` |
| **video** | One recorded asset (`videos[].id` / `video_ids[]` / `/v1/video?id=`) | `450101` |

**`session_id` is globally unique** and enough to recover `course_id`. `GET /v1/course/session?session_id=850101` (anonymous) returns `course_id: 70101` plus a nested `course` (names, college, term). Share already fans this out. Desktop course pages still enumerate via the **list** hop, which needs `course_id` **and** a login token. The Download panel's session-id row uses this detail hop (`getSessionDownloadInfo`) and then `/v1/video` — not the list.

Live identity is a separate namespace. A finished session’s nested `live.id` is the broadcast id (`l` in share payloads). Live-list rows carry the real course id on `session.course_id` (present on sampled rows); nested `course.id` is often missing. **A broadcast id is resolvable on its own**: `GET /v1/live?id=<live id>&with_session=true&with_course=true` (anonymous) returns the broadcast plus its session and full course — including `course.id` and `classrooms[]`, neither of which a list row has. Never page the live list to find a row by id.

`GET /v1/video?id=` returns `course_id: 0` and `session_id: 0` — you cannot go video → session.

Share payload v2/v3 stores `c` / `s` / `l` (course / session / live). `c` is denormalised convenience for recorded links; Index D1 is ids-only and hydrates titles from Yanhekt at read time.

### 9.5 Catalog, course, session, live

Used by desktop `ApiClient` and web `/api/yanhekt/*`. Query `semesters[]` is repeated for each tag id (empty = all terms). `keyword` on course list accepts a name **or** a numeric course id (`keyword=70101` returns one row).

#### `GET /v2/course/list`

Anonymous. Paginator. **Only** this list (and subscribe/private list) returns `classrooms[]`. Professors here are **strings**.

```json
{
  "code": 0,
  "message": "",
  "data": {
    "current_page": 1,
    "last_page": 1,
    "per_page": "2",
    "total": 1,
    "data": [
      {
        "id": 70101,
        "name_zh": "泛函分析",
        "name_en": "Functional Analysis",
        "code": "100990101",
        "number": "20252026110099010101",
        "school_year": "2025-2026",
        "semester": "1",
        "college_name": "数学与统计学院",
        "college_code": "217",
        "participant_count": 61,
        "image_url": "https://coss.yanhekt.cn/images/colleges/shuxue.png",
        "professors": ["沈墨白"],
        "classrooms": [
          { "id": 201, "name": "明理楼A302", "number": "9901A3002X" }
        ]
      }
    ]
  }
}
```

(`semester` is a **string** on the list, a **number** on `/v1/course`. Writers stringify.)

#### `GET /v1/course?id=70101&with_professor_badges=true`

Anonymous. Single object. **No `classrooms`.** Professors are objects. Cover often comes from `image_url` or `college.image_url`.

```json
{
  "code": 0,
  "data": {
    "id": 70101,
    "name_zh": "泛函分析",
    "name_en": "Functional Analysis",
    "school_year": "2025-2026",
    "semester": 1,
    "college_name": "数学与统计学院",
    "image_url": "https://coss.yanhekt.cn/images/colleges/shuxue.png",
    "professor_badges": ["6100000002"],
    "professors": [
      { "id": 4001, "name": "沈墨白", "title": "副教授", "badge": "6100000002" }
    ],
    "college": { "id": 36, "name": "数学与统计学院", "name_en": "School of Mathematics and Statistics" },
    "tags": [
      { "param": "degrees", "name": "本科" },
      { "param": "colleges", "name": "数学与统计学院" },
      { "param": "attributes", "name": "专业课" },
      { "id": 100, "param": "semesters", "name": "2025-2026 第一学期" }
    ]
  }
}
```

Desktop `getCourseInfo` uses this hop (anonymous-ok) then the session **list** (auth). Share uses it to fill professors when session-nested `course` is thin.

#### `GET /v2/course/session/list?course_id=70101`

**Auth required** (`data: []` if not). Bare array (not a paginator). This is how desktop/web hydrate playback: `videos[].main` / `videos[].vga` are the unsigned VOD URLs we later sign.

> **The apps read the `/v1` twin** (`GET /v1/course/session/list?course_id=`): same bare-array shape, richer rows (`user_progress`, mic `audio`), and it answers for earlier terms. From 2026-10-22, `/v2` was seen answering `data: []` for courses that have sessions. See [§9.5.1](#9x-v1-twins-of-the-v2-endpoints). The desktop app also asks `/v2` when `/v1` is empty for a course that is not from an earlier term. When the lists are empty, the desktop app and the web app fall back to the Index's session ids (`share.ruc.edu.kg/api/courses/{id}/sessions`, share/docs/api.md) and read each session by id.
>
> **Earlier terms (2026-11):** for a course of a term before the current one, `/v1/course`, `/v2/course/session/list`, `/v1/course/session` and `/v1/video` all answer `12121028` 课程已过期. For such a course both apps use only the signed-in `/v1` list for such a course: its rows carry the playback URLs, the mic URL (`audio`) and `user_progress`. A course counts as earlier when its term (the caller's, the course detail's, or on desktop the course index on this computer's) is before the current term (`/v1/tag/semester/default`; both apps keep the last answer, desktop in its store and web in local storage, and use it without asking while it is under an hour old), or once any of those four answered with the expiry code. The shape below is common to both versions.

Probe: **29** sessions; first row is `850101`:

```json
{
  "code": 0,
  "data": [
    {
      "id": 850101,
      "course_id": 70101,
      "title": "第1周 星期三 第2大节",
      "week_number": 4,
      "day": "3",
      "started_at": "2025-09-17 09:55:00",
      "ended_at": "2025-09-17 11:30:00",
      "location": "9901A3002X",
      "video_ids": [450101],
      "videos": [
        {
          "id": 450101,
          "duration": "5936",
          "format": "m3u8",
          "main": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/Video1/Video1.m3u8",
          "vga": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/VGA/VGA.m3u8",
          "start_main": "0",
          "start_vga": "21"
        }
      ]
    }
  ]
}
```

`day` is a string here, a number on session-by-id. The block above is the subset common to both versions; for the **full v1-twin row** (which adds `user_progress`, `parent_id`, `section_group`, `weight`, and audio sidecar fields on `videos[]`) and the v2-only keys (`is_live`, `is_record`, `section_big_*`, `week_type`) see [§9.5.1](#9x-v1-twins-of-the-v2-endpoints).

#### `GET /v1/course/session?session_id=850101&with_video=true`

Anonymous. Desktop: `getSessionDownloadInfo` (Open by ID, Download panel → download by session id/URL, the CLI) and the course page's index fallback (rows rebuilt by id) send it without the Bearer when "prefer anonymous" is on; `getSessionProgress` sends the same URL with it (see `user_progress` below). Share `fetchSession` / `fetchLectureMeta` use this. Nested `course` has **no professors** and empty `image_url`; overlay `/v1/course` for those. `with_video=true` still does **not** attach `videos[]` — only `video_ids`. Recover VOD via `/v1/video?id=` or the authenticated list.

```json
{
  "code": 0,
  "data": {
    "id": 850101,
    "course_id": 70101,
    "title": "第1周 星期三 第2大节",
    "week_number": 4,
    "day": 3,
    "started_at": "2025-09-17 09:55:00",
    "ended_at": "2025-09-17 11:30:00",
    "location": "9901A3002X",
    "badge": "6100000002",
    "video_ids": [450101],
    "course": {
      "id": 70101,
      "name_zh": "泛函分析",
      "name_en": "Functional Analysis",
      "college_name": "数学与统计学院",
      "school_year": "2025-2026",
      "semester": 1,
      "image_url": ""
    },
    "live": {
      "id": 650101,
      "source_id": 70101,
      "status": 3,
      "title": "泛函分析",
      "subtitle": "明理楼A302",
      "target": "https://clive13.yanhekt.cn/live/23375_Video1.m3u8",
      "target_vga": "https://clive13.yanhekt.cn/live/23375_VGA.m3u8",
      "target_room": "https://clive13.yanhekt.cn/live/23375_Video2.m3u8"
    },
    "user_progress": []
  }
}
```

Finished `live.target*` URLs 404 on the CDN; they are useful while `status` is live. Auth does **not** add `videos[]` here.

**`user_progress`.** Anonymous (and auth when this account has never played the session) is `[]` — that is what the 泛函分析 probe returned even with Bearer. After a watch, the same GET with Bearer returns an **object** instead of an array:

```json
{
  "id": "<row id>",
  "badge": "<account badge>",
  "session_id": 850101,
  "progress_overall": "5936",
  "progress_current": "2300",
  "status": 0,
  "created_at": "<first watch>",
  "updated_at": "<last heartbeat>"
}
```

`progress_overall` / `progress_current` are decimal **strings** of integer seconds. `current` is the playhead. `overall` is **not** the session duration: in account samples it is never below `current` and is often far under the recording's length, which fits the furthest point reached. The apps read `current` only.

Desktop reads it through `ApiClient.getSessionProgress` — the same URL as the by-id lookup, but its endpoint rule is `bearer` (never anonymous, [yanhekt-requests.md](yanhekt-requests.md) A2), since the field only exists for the account holding the Bearer. Parsing (`[]` vs object, the strings, the resume rule) is pure and lives in `@common/watchProgress`: a position under 10 s, or within 15 s of the end of the recording (`videos[].duration`), starts at 0.

#### `PUT /v1/course/session/user/progress`

Official SPA, while a recorded session is playing. **Auth required.** Used by both AutoSlides clients (a setting per surface, default on); allowlisted as an exact-match `PUT` on the web Worker.

```http
PUT /v1/course/session/user/progress
Content-Type: application/json
Authorization: Bearer <32-hex>
Xdomain-Client: web_user

{"session_id":"850101","seconds":2305}
```

```json
{ "code": 0, "message": "", "data": { "success": true } }
```

`session_id` is a string; `seconds` is the current playhead (same unit as `progress_current`). The official player posts this as a heartbeat; a later `GET /v1/course/session?session_id=` then shows the object above.

Desktop sends it from `renderer/shared/services/watchProgressService.ts`, shared by the playback page and the Lectures player: a **wall-clock** 5 s interval reporting `floor(currentTime / 5) * 5` whenever that bucket changes and the video is playing, plus one final report on teardown. Wall-clock rather than `timeupdate` because a watch tab may run at 16x, where media time would fire several PUTs a second. Both surfaces are user-controlled (`resumeFromServerProgress` / `resumeFromServerProgressLectures`, **default on** since 22.42 — the position is the user's own, on the platform they are signed in to, and the official player behaves the same way); **task-queue tabs never resume or report** — a batch extraction must cover the lecture from 0.

**Web sends it from the relay instead.** A 5 s interval would cost ~1000 Worker requests per 90-minute lecture — four times what streaming it costs — so the heartbeat rides a request the browser is already making. `getRecordedPlaybackData` adds `&sid=<session id>` to the relay playlist URL; `relay/`'s rewriter carries it into every segment line; and an hls.js `fLoader` appends the live playhead as `&p=<floor(t/5)*5>` to each segment fetch. The relay then PUTs it inside `ctx.waitUntil` — a **subrequest**, which Cloudflare does not bill as a request. The relay cannot derive the position itself: hls.js fetches up to a full 30 s buffer ahead, so a segment's own media offset would resume the lecture roughly a minute late. The only billed reports are at the edges: **on pause** (the play→pause edge, spotted in a purely local 5 s tick so it covers every way a video can stop, in single and dual mode) and **on close** (`stop()` plus a `pagehide` handler). There is deliberately no wall-clock fallback for sessions that cannot piggyback — native HLS, or a relay that ignores `sid` — because that would reintroduce exactly the per-lecture-minute cost the design exists to avoid; those viewers still resume correctly and lose only granularity if the tab is killed mid-play. Native HLS is narrower than "Safari": `Hls.isSupported()` is true wherever `ManagedMediaSource`, `MediaSource` or `WebKitMediaSource` exists, so desktop Safari, iPadOS and iOS 17.1+ all piggyback — it is iPhones before 17.1 and MSE-disabled browsers that do not. Dual streams report from the **master** instance only. This is the one place `relay/` forwards `t=` to Yanhekt, as the Bearer the progress API requires, and it only happens when the caller sends `sid`.

#### `GET /v2/live/list`

`page`, `page_size` (desktop default 16), optional `keyword`, optional `user_relationship_type` (`0` / omitted = public catalog, **anonymous-ok**; `1` = personal, **auth**, unauth → empty array).

Public catalog is a paginator (probe: thousands of rows). A row:

```json
{
  "id": 760101,
  "title": "概率论实验",
  "subtitle": "博学楼403",
  "status": 1,
  "schedule_started_at": "2026-03-11 15:15:00",
  "schedule_ended_at": "2026-03-11 17:40:00",
  "participant_count": 126,
  "img": "https://coss.yanhekt.cn/images/colleges/shuxue.png",
  "source_id": 73001,
  "target": "https://clive10.yanhekt.cn/live/10001_Video1.m3u8",
  "target_vga": "https://clive10.yanhekt.cn/live/10001_VGA.m3u8",
  "target_room": "https://clive10.yanhekt.cn/live/10001_Video2.m3u8",
  "course": { "id": null, "image_url": "" },
  "session": { "course_id": 73001, "professor": null, "section_group_title": "第2周 星期三 第4大节" }
}
```

**No `name_en` anywhere on a live row** — not at the top level, not on the nested `course`, which also has no `id`. An English UI therefore falls back to the Chinese broadcast title unless something resolves it: use the row's `session.course_id` with `GET /v1/course?id=` (anonymous, ~1.6 KB), cached per **course** so a weekly course costs one lookup for all its broadcasts. Desktop does this on every live surface (`features/course/liveCourseTitles.ts`); web does it on the player only, and a cold deep link gets it free from `/v1/live?id=`.

Our `LiveStream.status` comment is `0=ended, 1=live, 2=upcoming`. Live-list rows in this probe used `1` (same-day) and `2` (later days); a **finished** session’s nested `live.status` was `3`. Prefer schedule timestamps. Cover: use `img`, not `course.image_url` (often `""`). Course id: use `session.course_id` (or `source_id`), not `course.id`.

#### `GET /v1/live?id=760202&with_session=true&with_course=true`

Broadcast detail **by id**, anonymous-ok. Example: live `760202` / course `68001`.

**Both `with_*` flags are required.** Omitting either answers `61101114 系统繁忙` with `data: []` — a hard error, not a partial payload. Unknown id → `12131011 直播不存在`; missing `id` → `61101210`.

This is the only way to resolve a broadcast id without paging the live list, and it is what `web/` uses for a cold deep link to `/player/live/:id` (`PlayerRoute.hydrateLive`).

**It is also the live → session lookup (23.72).** `session.id` here is the session behind the broadcast, and the session exists before the class starts (its `video_ids` stay `[]` until the recording attaches). Live extraction names its folder `__c<course>s<session>l<live>` from it: the session id makes the folder findable by session, the live id keeps it apart from the recorded extraction of the same session (the titles are identical, and extraction appends into an existing folder). The managed note title token has room for one of `s`/`l`, so a live watch note is titled `c<course>s<session> · …`, the same note the recording's watch note uses. One lookup per broadcast, cached for the renderer's life (desktop `features/course/liveSessionIds.ts` → `ApiClient.getLiveSessionId`, web `composables/liveSessionIds.ts` → `getLiveById`), awaited for up to 5s when extraction builds the name; a failure or timeout keeps the old `__c<course>l<live>` name. The Lectures slides strip prefers the folder without `l` when both match a session, since live folders have no `timeline.json`. Deliberately not used: the `/v1/live/list` twin's `session_id` ([§9.5.1](#9x-v1-twins-of-the-v2-endpoints)).

The payload is a live-list row **plus** more, so `transformLiveStreamToCourse` consumes it unchanged:

| Field | List row | `/v1/live?id=` |
|---|---|---|
| `id`, `title`, `subtitle`, `status`, `schedule_*`, `target`, `target_vga`, `img` | yes | identical |
| `session` | 5 keys (`badge`, `course_id`, `number`, `section_group`, `section_group_title`) | 21 keys — adds `id`, `title`, `week_number`, `day`, `started_at`/`ended_at`, `location`, `professor` |
| `course.id` | **null** | real course id |
| `course.name_en` | absent | present |
| `course.classrooms[]` | **absent** | present — the only live-side source, and what adaptive SSIM needs |
| `participant_count` | present (e.g. `69`) | **absent** |
| `looking_count` | absent | present — *current viewers*, not enrolment. Do **not** map it onto `participant_count` |

`session.professor` can still be `null` here (observed on `760303`), same as on list rows — keep the optional chaining.

`course.name_en` arrives HTML-escaped on some courses (`Theory &#97;nd Practice of Numerical Methods`) — the dirty-`name_en` case: render through `usableEnglishTitle()`, which decodes entities before its CJK check.

#### `GET /v1/tag/semester/default`

The term picker's only source (2026-10-22). Yanhekt dropped the `semesters` row from `/v1/tag/list?with_sub=true` (now only `degrees`, `colleges`, `attributes`), so there is no term list upstream. This one anonymous call returns the current term's row: `{ id: 110, parent_id: 4, name: "2026-2027 第一学期", param: "semesters", sort: 17, … }`. `getAvailableSemesters` (desktop main and `web/frontend/src/lib/api.ts`) returns it as the picker's single, preselected option; `parseSemesterName` turns `2025-2026 第一学期` into `{ schoolYear: 2025, semester: 1, labelEn: "2025 Fall" }`. No hardcoded fallback: a failure throws, the picker stays empty and search runs unfiltered. The full term list will come from the Index once it is live. Probe the same day: `/v2/course/list` now **ignores** `semesters[]` (`92`, `110`, `107+110` and no filter all answer the same 2955 current-term courses), so the picker is cosmetic until the Index backs it.

#### Personal course lists (auth)

- `GET /v2/course/private/list?page=&page_size=&user_relationship_type=1&with_introduction=true` — enrolled courses. Unauth: empty array. Shape of a row matches course list (string professors, `classrooms[]`).
- `GET /v1/course/subscription/list?page=&page_size=` — **strict** auth (`61101113`). Default upstream `page_size` is **4** if omitted; always pass an explicit size. Rows are richer (`professor_names`, object `professors`, `college`, `professor_badges`, …). Desktop pins vs web subscriptions: [product names](#product-names-are-per-surface-owner-rulings).
- `POST /v1/course/subscription` body `{ "course_id": "<id>" }`; `DELETE` same URL + same JSON body. `Content-Type: application/json` is required on DELETE-with-body. Success `{ code: 0 }`. (Not live-tested.)

<a id="9x-v1-twins-of-the-v2-endpoints"></a>

#### 9.5.1 v1 twins of the v2 endpoints

**Every cbiz `/v2` endpoint the official SPA calls also answers under `/v1`, and as of 2026-10-22 the `/v1` twin is equal-or-better on all five.** There is no `/v3` twin — those answer `61101114 系统繁忙` (route does not exist). The SPA itself calls only the `/v2` form; the `/v1` twins are undocumented upstream but live. Probe matrix (token / no token / bogus token) saved reasoning below.

The switch was prompted by `/v2/course/session/list` returning `code: 0, data: []` **even with a valid token** for courses that have sessions, from 2026-10-22. **Session lists use the `/v1` twin; the other endpoints are safe to switch too but watch the unauth failure mode (below).**

| Endpoint | `/v1` vs `/v2` today | Unauth (`/v1` → `/v2`) |
|---|---|---|
| `course/session/list?course_id=` | **The apps use v1 first** (v2 has been seen empty since 2026-10-22). v1 rows carry `user_progress`, `parent_id`, `section_group`/`section_group_title`, `weight`, and `videos[]` with `audio`/`audio_origin` + `session_id`. v2 rows have `is_live`/`is_record`/`section_big_*`/`week_type` but **no `user_progress` and no audio sidecar** | both silent-empty; a real token is required, bogus does not unlock |
| `course/private/list` (enrolled) | v2 returns a **subset** of enrolled courses with fewer fields; v1 returns **all**, with `college`, `session_count`, `professor_names`, `introduction`, … | **v1 strict `61101113`** → v2 silent-empty |
| `course/list` (catalog) | v1 is a **superset**: more rows, same ids where they overlap, plus 12 fields per row v2 drops (`college`/`college_id`, `session_count`, `session_ongoing`, `type`/`type_name`, `video_status`, `visibility`, `professor_names`, `professor_badges`, `is_record_room`, `lx_state`). v2 has no field v1 lacks | both anonymous |
| `live/list` | **different list**: v1 rows carry `session_id` (v2 drops it); v2 adds `started_at`/`ended_at`/`code_required`. Different order (v1 ascending id, v2 descending) and totals | public: both anonymous. `user_relationship_type=1`: **v1 `12131112`** → v2 silent-empty |
| `course/graph/list` (college-grouped catalog; **unused by us**) | college-bucketed `{ college, list[] }`; v1 returns one more college group than v2 | both anonymous |

**What we do:** desktop `ApiClient.getCourseSessions` and web `getCourseInfo` ask the `/v1` twin. Desktop only: when it answers an empty list for a course that is not from an earlier term, `/v2` is asked too, in case `/v1` later goes the way `/v2` did; a `/v2` failure leaves the list empty. The web asks `/v1` only. A non-zero `code` from `/v1` throws. The other twins are not switched yet. When the lists are empty, both apps ask the Index for the course's session ids and read each by id (`/v1/course/session`, anonymous upstream), so a course the account may not list still shows its sessions; on the web those rows carry no stream URLs and the player resolves them by session id.

**The trap when switching:** the `/v1` twins of the *personal* lists fail **loudly** (`61101113` / `12131112`) where the `/v2` forms fail **silently** (`code: 0, data: []`). Code that moves to a `/v1` twin must treat those codes as "not logged in / retry auth", not as "no results".

##### Response structures (v1 twins)

Ids and personal fields below are fictional / redacted; field **names and types** are as observed. Each twin returns the same `{ code, message, data }` envelope; only `data` is shown.

**`GET /v1/course/session/list?course_id=70101`** — bare array, **auth required** (silent `[]` otherwise). The v2 twin is the same shape minus the v1-only keys. Full row (compare the trimmed common subset in [§9.5](#95-catalog-course-session-live)):

```json
{
  "id": 850101,
  "course_id": 70101,
  "parent_id": 0,
  "title": "第1周 星期三 第2大节",
  "chapter": "",
  "number": "2",
  "week_number": 4,
  "day": 3,
  "section_group": 1,
  "section_group_title": "第2大节",
  "section_start": 3,
  "section_end": 4,
  "weight": 0,
  "state": 2,
  "professor_id": 4001,
  "badge": "6100000002",
  "university_id": 100,
  "started_at": "2025-09-17 09:55:00",
  "ended_at": "2025-09-17 11:30:00",
  "location": "9901A3002X",
  "video_ids": [450101],
  "videos": [
    {
      "id": 450101,
      "course_id": 0,
      "session_id": 0,
      "type": 2,
      "format": "m3u8",
      "path": "2025/09/17/41234567/0",
      "main": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/Video1/Video1.m3u8",
      "main_origin": "",
      "vga": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/VGA/VGA.m3u8",
      "vga_origin": "",
      "room": "",
      "room_origin": "",
      "audio": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/SubAudio/09_53_19_21.aac",
      "audio_origin": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/SubAudio/09_53_19_21.aac",
      "duration": "5936",
      "start_main": "0",
      "start_vga": "21",
      "start_room": "",
      "created_at": "2025-09-17 11:31:00",
      "updated_at": "2025-09-17 11:31:00"
    }
  ],
  "user_progress": {
    "id": 11,
    "badge": "6100000002",
    "session_id": 850101,
    "progress_overall": "5936",
    "progress_current": "2300",
    "status": 0,
    "created_at": "2025-09-18 20:00:00",
    "updated_at": "2025-09-18 20:40:00"
  }
}
```

- **v1-only** vs the v2 twin: `parent_id`, `section_group`, `section_group_title`, `weight`, `user_progress`, and on each `videos[]` entry `session_id`, `room`/`room_origin`, **`audio`/`audio_origin`** (the classroom mic sidecar, [§9.6](#96-recorded-vod-and-the-cdn)). **v2-only**: `is_live`, `is_record`, `section_big_start`/`section_big_end`, `week_type`.
- `user_progress` is the same per-account watch-history object as on session-by-id ([§9.5](#95-catalog-course-session-live)): an **object** after this account has played the session, `[]` otherwise. The decimal-string seconds parse through `@common/watchProgress`. So the v1 list hop carries resume state the v2 list never did. It is also the **resume fallback for expired courses**: session-by-id refuses them with `12121028`, so desktop `getSessionProgress` and web `getResumePosition` take the course id and read this row instead (web reads it uncached, past the list's 5-minute memo).
- `videos[].session_id` / `course_id` are `0` here, same as `/v1/video` — do not read ids back off a video.

**`GET /v1/course/list`** / **`GET /v1/course/private/list`** — Laravel paginator (`{ current_page, last_page, per_page, total, data: [...] }`). `course/list` is anonymous; `private/list` is **auth, strict `61101113`** unauth (the v2 twin is silent-empty). A row is a **superset** of the v2 course-list row:

```json
{
  "id": 70101,
  "name_zh": "泛函分析",
  "name_en": "Functional Analysis",
  "code": "100990101",
  "number": "20252026110099010101",
  "school_year": "2025-2026",
  "semester": 1,
  "type": 1,
  "type_name": "专业课",
  "state": 2,
  "visibility": 1,
  "video_status": 1,
  "lx_state": 0,
  "lx_url": "",
  "is_record_room": 1,
  "orientation": 0,
  "participant_count": 61,
  "views": 1200,
  "session_count": 29,
  "session_ongoing": 0,
  "image_url": "https://coss.yanhekt.cn/images/colleges/shuxue.png",
  "university_id": 100,
  "university_code": 10007,
  "college_id": 36,
  "college_code": "217",
  "college_name": "数学与统计学院",
  "college": { "id": 36, "university_id": 100, "code": "217", "name": "数学与统计学院", "name_en": "School of Mathematics and Statistics", "image_url": "https://coss.yanhekt.cn/images/colleges/shuxue.png", "parent_code": "" },
  "professor_names": ["沈墨白"],
  "professor_badges": ["6100000002"],
  "professors": [
    { "id": 4001, "name": "沈墨白", "title": "副教授", "badge": "6100000002", "university_id": 100, "college_id": 36, "college_code": "217", "profile": "", "personal_page": "" }
  ],
  "classrooms": [ { "id": 201, "name": "明理楼A302", "number": "9901A3002X" } ],
  "introduction": "本课程…"
}
```

- `semester` is a **number** here (the v2 course-list row stringifies it to `"1"`).
- vs the v2 course-list row, v1 adds: `college` (object) + `college_id`, `type`/`type_name`, `visibility`, `video_status`, `lx_state`, `is_record_room`, `session_count`, `session_ongoing`, `professor_names`, `professor_badges` (v2 keeps only the `professors[]` objects). No v2 field is missing from v1.
- `introduction` appears only on `private/list` with `with_introduction=true`. On `course/list`, `classrooms[]` is populated; on `private/list` the probe's `classrooms` was `[]`.

**`GET /v1/live/list`** — paginator. Public (no `user_relationship_type`, or `0`) is anonymous; `user_relationship_type=1` is **auth, `12131112`** unauth (the v2 twin is silent-empty). The v1 row carries the full nested `course` and `session`, and — unlike v2 — a top-level **`session_id`**:

```json
{
  "id": 760101,
  "title": "概率论实验",
  "subtitle": "博学楼403",
  "status": 1,
  "state": 2,
  "type": 1,
  "visibility": 1,
  "views": 300,
  "participant_count": 126,
  "location": "9901B4003X",
  "schedule_started_at": "2026-03-11 15:15:00",
  "schedule_ended_at": "2026-03-11 17:40:00",
  "img": "https://coss.yanhekt.cn/images/colleges/shuxue.png",
  "source_id": 73001,
  "source_type": 1,
  "session_id": "850901",
  "target": "https://clive10.yanhekt.cn/live/10001_Video1.m3u8",
  "target_vga": "https://clive10.yanhekt.cn/live/10001_VGA.m3u8",
  "target_room": "https://clive10.yanhekt.cn/live/10001_Video2.m3u8",
  "course": { "id": 73001, "name_zh": "概率论实验", "name_en": "Probability Lab", "college_name": "数学与统计学院", "school_year": "2025-2026", "semester": 1, "image_url": "", "classrooms": [ { "id": 301, "name": "博学楼403", "number": "9901B4003X" } ] },
  "session": { "id": 850901, "course_id": 73001, "section_group_title": "第2周 星期三 第4大节", "professor": { "id": 4002, "name": "周子衿", "title": "讲师", "badge": "6100000003" } }
}
```

- **v1-only**: top-level `session_id` (a **string**), and a **fully populated** nested `course` (with `id`, `name_en`, `classrooms[]`) and `session` (with `professor`) — the v2 public row has a thin `course` (`id: null`, `name_en` absent) and adds instead `started_at`, `ended_at`, `code_required`.
- Because the v1 row already has `session.course_id` and a rich `course`, the per-course title lookup `/v1/course?id=` ([§9.5](#95-catalog-course-session-live)) is unnecessary when paging the v1 live list — though we still call v2 for the public list, so that lookup stays.
- `status`: same `0=ended, 1=live, 2=upcoming` as the v2 row; prefer the schedule timestamps.

**Probe, 2026-10-22 (anonymous, public list, ~02:00 so nothing live):**

- **`session_id` is correct.** For rows sampled across the list, `GET /v1/course/session?session_id=<session_id>&with_video=true` matched the live row on course id (`session.course_id` = `course.id` = `source_id` = session `course_id`), course title, `section_group_title`, `location`, schedule start/end, and the session's nested `live.id` pointed back to the live id. It is the only way to learn a live's session id **before** the class: `/v2` rows carry none.
- **Both public lists hold only upcoming rows.** Every row was `status: 2`, scheduled from today to ~10 days out (`2026-10-22 08:00` … `2026-11-01 18:30`). Ended lectures are not listed. `status=1` filter → empty (nothing live); **`status=0` filter on `/v1` → `12131113`** (rejected).
- **v1 lists fewer rows than v2: 6,027 vs 6,395.** Every v1 id is in v2; the 368 v2-only rows look the same (`visibility: 3`, `type: 0`, `source_type: 1`), so the reason is unknown. For a v2-only row, `GET /v1/live?id=` still returns `session_id` and `session.id`. **Switching the list wholesale to v1 drops lectures;** keep v2 for the list and resolve the session id from v1 (match by live id, or the per-id detail).
- An upcoming session already exists by id, with `video_ids: []`. The recording attaches after the class (the sample video's `created_at` is about a minute after `ended_at`), so re-read the session later for `video_ids`. Not yet observed: a live-now or just-ended row, and `video_ids` filling in.

**`GET /v1/course/graph/list`** (unused by us) — bare array, anonymous, grouped by college. Each element is `{ college: { code, name }, list: [ course… ] }` where each `list[]` course is a graph-flavoured row (`class_number`, `credit`, `duration`, `comment`, `graph: { graph_gid }`, `professors` as **strings**). v1 returned one more college group than v2 (16 vs 15) on the probe; we read neither.

### 9.6 Recorded VOD and the CDN

#### `GET /v1/auth/video/token?id=0`

Anonymous. `id=0` is what we send (the official site sometimes sends a badge; `0` is accepted). Returns a **16-char** token, `now` / `expired_at` unix seconds, TTL **600s**. Relay caches it under a synthetic key with expiry minus 30s (floor 60s). Desktop caches per login token with a configurable refresh window.

```json
{ "code": 0, "data": { "token": "<16-char>", "expired_at": 1788945263, "now": 1788944663 } }
```

#### `GET /v1/video?id=450101`

Anonymous. Desktop calls it for the mic URL of a video no `/v1` session list read has answered (`getVideoAssets`: rows from the `/v2` or index fallback, or a video whose list was not read; [yanhekt-requests.md](yanhekt-requests.md) D6) and for download by session id (`getSessionDownloadInfo`, session-by-id → `video_ids[0]` → here), since session-by-id only returns `video_ids`. The web calls it for the mic URL of a video no `/v1` list read on the page has answered ([yanhekt-requests.md](yanhekt-requests.md) §5) and for a cold player link (`getSessionById`, same two hops):

```json
{
  "code": 0,
  "data": {
    "id": 450101,
    "course_id": 0,
    "session_id": 0,
    "format": "m3u8",
    "main": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/Video1/Video1.m3u8",
    "vga": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/VGA/VGA.m3u8",
    "audio": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/SubAudio/09_53_19_21.aac",
    "audio_origin": "https://cvideo.yanhekt.cn/vod/2025/09/17/41234567/0/SubAudio/09_53_19_21.aac",
    "duration": "5936",
    "start_main": "0",
    "start_vga": "21"
  }
}
```

`main` = camera, `vga` = screen. Those two `.m3u8` URLs are **not** playable raw (CDN **403** until path-encrypt + query signature). Course pages take `main` / `vga` from the authenticated session **list**; download-by-session-id and the web's cold player link (`/player/recorded/{course}/{session}` opened directly) read them from here, so such a link plays even for a course the account's list does not show. The list then only fills the player's playlist.

**`audio` / `audio_origin` — classroom SubAudio sidecar.** `GET /v1/video` and the `/v1/course/session/list` rows' `videos[]` return them. They are absent from:

- authenticated `/v2/course/session/list` `videos[]` (same video id `450101` has `main`/`vga`/`start_*` but no `audio*`)
- anonymous `/v1/course/session` (no `videos[]` at all, only `video_ids`)
- live list (`target` / `target_vga` / `target_room` only)

The file sits next to the VOD as `…/{asset}/0/SubAudio/{HH}_{MM}_{SS}_{ms}.aac`. The timestamp is the recorder clock, typically ~1–2 minutes before `started_at` (this lecture: `09_53_19_21` vs session `09:55:00`). It is **not** referenced from the signed HLS playlists — `Video1.m3u8` / `VGA.m3u8` are plain `#EXTINF` + `.ts` lists (no `#EXT-X-MEDIA`, no `.aac`). Official playback uses whatever audio is already muxed into those TS segments.

Unlike the playlists, the AAC is **unsigned and world-readable**: a bare `GET` with no Origin, token, or signature returns HTTP 200, `Accept-Ranges: bytes`, ADTS magic `0xFFF1`. This lecture was 96 253 248 bytes for 5936 s (~130 kbps) — a speech-rate classroom mic stem, not a second HLS.

**It is zero-aligned with the video, despite the filename.** `ffprobe` over HTTP reports `aac, 32000 Hz, stereo, duration 5934.74 s` against the API's video `duration: 5936` — so the `09_53_19` is a recorder-clock *label*, not a lead-in, and no offset correction is needed. Do not re-derive this from the filename arithmetic; it looks like a ~100 s lead and is not one.

**What AutoSlides does with the mic track.** Yanhekt's own UI warns 音源为蓝牙话筒，若老师未使用蓝牙话筒，则该路音频没有声音 — the track exists per-room and is silent when the teacher did not wear the mic, which is why nothing about it is assumed to be present.

- **Resolution is lazy and memoised.** Because only `/v1/video` carries the URL, knowing whether a lecture has a mic track costs one request per video id. The session page therefore always shows its mic button and resolves on click; `ApiClient.getMicAudioUrl` caches the answer, including the negative one.
- **Download** is `main/video/audioDownloadService.ts`, not the m3u8 downloader (no signing, no playlist, no ffmpeg). It writes `<outputDir>/audio_…__c<course>s<session>.aac` via a `.part` temp, and shares the intranet-aware axios factory (`main/infra/intranetAxios.ts`) with the m3u8 path so the campus host rewrite applies. `DownloadItem.videoType` gained `'audio'`; `download:cancel` routes by which service owns the id.
- **Playback** proxies it at `GET /audio?originalUrl=` on the local video proxy — unsigned, but proxied so intranet mode can rewrite the host. Range is forwarded and 206 passed through. The proxied URL is exposed as a sibling `audioUrl` on `VideoPlaybackUrls`, never as a `streams` entry (`streams` is the *video* stream list, enumerated by the stream picker and by the task queue).
- **On disk** it is a first-class Lectures asset: `[vtype=audio]`, counted in FILES, never in "Dual", and never a poster source or a `<video>` source.

#### Empty playlists

A failed Yanhekt transcode is still HTTP 200: `#EXT-X-TARGETDURATION:0` and one zero-length segment. hls.js raises no error, so the player used to spin and the downloader used to hand an empty file to FFmpeg. `@common/recordingProblems` (`detectEmptyPlaylist`) is what the desktop task queue and m3u8 downloader check. The player guard (`attachEmptyRecordingGuard`) lives in the `videoErrorRecovery` drift pair, so the web player stops the same way. Say so and stop; do not retry.

#### Path encrypt + query signature

Used by desktop `videoProxyService` / `m3u8DownloadService` / LAN relay and by `relay/src/yanhekt.ts`. Web does not sign; it asks the relay.

1. Path: insert `md5(VIDEO_MAGIC + "_100")` = `c3d47d7b3aa8caf2983b313cb6cd142f` immediately before the filename.
2. Query: `Xvideo_Token` (from the token endpoint), `Xclient_Timestamp`, `Xclient_Signature = md5(VIDEO_MAGIC + "_v1_" + timestamp)`, `Xclient_Version=v1`, `Platform=yhkt_user`.

```
https://cvideo.yanhekt.cn/vod/…/Video1/c3d47d7b3aa8caf2983b313cb6cd142f/Video1.m3u8
  ?Xvideo_Token=…&Xclient_Timestamp=…&Xclient_Signature=…&Xclient_Version=v1&Platform=yhkt_user
```

A CDN **403** means the video token or signature was rejected. Retry: drop the cached token, re-mint, re-sign (desktop, LAN relay, and cloud relay: up to 3 attempts). Never send the user Bearer to `cvideo`.

Live `clive*.yanhekt.cn` URLs play **unsigned**. Desktop may rewrite the host to a campus-intranet IP and bind the NIC; web plays the raw URL.

### 9.7 Account, notes, MinIO, logout

#### `GET /v1/user`

Strict auth. Desktop/web read `badge`, `nickname`, `gender`, `phone`. Probe keys (values redacted): `id`, `badge`, `nickname`, `gender`, `phone`, `avatar`, `email`, `university_id`, `type`, `supervisor`, `password_first`. Unauth: `61101113`.

#### `GET /v1/cas/logout`

Best-effort revoke. Desktop `ApiClient.revokeToken` / web `revokeToken` fire-and-forget so local sign-out never waits. `deactivate` / account-switch **must not** call this (token stays valid for the other account). Live response: `{ "code": 0, "message": "", "data": { "success": true } }`. A subsequent `GET /v1/user` with the same Bearer is `61101113`.

#### Notes (`/v1/note*`) — always auth, `61101113` if not

Web `notesClient` via the Worker allowlist. The former desktop client is archived. Group filter is **client-side** (list ignores `groupId`); `keyword=` **is** server-side. Folder names max **6** characters; no reserved names in AutoSlides Web. `note_group_id: 0` is rejected (`笔记分组ID不能小于1`); ungroup = create + copy + delete.

| Method | Path | Body / query | `data` we read |
|---|---|---|---|
| `GET` | `/v1/note/list?with_brief=false&keyword=&page=&page_size=&with_page=true` | — | Paginator. List `content` is `""` — fetch detail to edit. Keys include `id`, `uuid`, `title`, `note_group_id`, `version`, `created_at`, `updated_at` |
| `GET` | `/v1/note?id=` | — | Same plus stringified Editor.js `content`, `client_time`, `content_updated_time` |
| `POST` | `/v1/note` | `{ content: "", version: 2 }` | `{ id }` |
| `PUT` | `/v1/note` | `{ id, title, note_group_id? }` | `code: 0` |
| `PUT` | `/v1/note/content` | `{ id, content }` | `code: 0` |
| `DELETE` | `/v1/note` | `{ id }` | `code: 0` |
| `GET` | `/v1/note/group/list?with_note=false` | — | Array `{ id, name, notes, user_id? }` |
| `POST` | `/v1/note/group` | `{ name }` | `code: 0` (no id; re-list) |
| `DELETE` | `/v1/note/group` | `{ id }` | `code: 0` |

Write payloads come from `notesClient.ts` and the archived desktop client. A direct spot check on 2026-11-20 reproduced `12101114` for content writes, while the tested note reads, creation, title change, deletion and repeat image upload succeeded.

**Title limit (`PUT /v1/note`, checked 2026-11-23).** The limit is **80 characters**, not bytes: 80 ASCII characters and 80 Chinese characters (240 bytes) both save and read back exactly. 81 of either is refused with **HTTP 200** and a non-zero envelope code, and the note keeps its previous title:

```json
{
  "code": 61101210,
  "message": "标题不能大于80字",
  "displayable": true,
  "data": { "title": ["标题不能大于80字"] },
  "module": "user_regular_param"
}
```

Check `code`, not the HTTP status. On this validation error `data` is an object keyed by the rejected field, each with a list of messages, unlike the empty `data: []` of the `12101114` runtime error.

#### `POST /v1/minio/upload`

Auth. `multipart/form-data`: `file` (image blob), `bucket=notes`. Response `{ host, path }` → public URL `host+path` on `coss.yanhekt.cn` (same bytes hash to the same URL). Worker forwards body + `Content-Type` verbatim.

Public reads need no auth:

- `GET https://coss.yanhekt.cn/images/{YYYY}/{M}/{md5}.png`
- S3 `GET https://coss.yanhekt.cn/images?list-type=2&prefix=…` (`credentials: omit`) — resolve share-link short hashes to full keys. The prefix always starts with `YYYY/M/` and may include the short hash.
- Default cover `https://coss.yanhekt.cn/images/front_cover.png`

### 9.8 Campus CAS

Not Yanhekt, but it is how we mint the 32-hex token. Desktop `campusSso/casFlow.ts`; web `lib/campusSso.ts` (Worker-only — `sso.bit.edu.cn` has no CORS).

`SERVICE_URL = https://cbiz.yanhekt.cn/v1/cas/callback`.

| Step | Call | Notes |
|---|---|---|
| 1 | `GET https://sso.bit.edu.cn/cas/login?service=…callback` | HTML: `#login-page-flowkey` (`execution`), `#login-croypto` (AES key), form action |
| 2 | `GET …/cas/api/protected/user/findCaptchaCount/{username}` | If a graphic captcha is required, **fail** with `captcha_required` — we never solve it |
| 3 | `POST` form action | `username`, AES-ECB password, `type=UsernamePassword`, `execution`, `croypto`. 302 → ticket; 200 + 2FA markers → SMS flow |
| 4 | `POST …/sms/getPhoneNumberByUserId` | RSA **PKCS#1 v1.5** + AES envelope (`hasCrypto`, `privateKey`). Web needs `nodejs_compat` |
| 5 | `POST …/sms/publicNoToken/sendSmsCode` | `{ phone, businessNo: "0008" }` |
| 6 | `POST …/sms/checkToken` | `{ phone, token: code, delete: false, trustDevice: true }` |
| 7 | `POST` 2FA form | `type=smsLogin`, `password=<code>`, `trustDevice=true`. 302 → ticket |
| 8 | `GET https://cbiz.yanhekt.cn/v1/cas/callback?ticket=ST-…` | 302 `Location` with `?token=<32-hex>` |

Desktop parks the live CAS cookie jar in memory for 300s (dies on renderer reload). Web AES-GCM-seals that bag into a `resumeToken` (`SSO_RESUME_KEY`; unset → 2FA accounts fall back to token-paste). Durable `trustDevice` cookies skip SMS on a known device (desktop `ssoDeviceCookies`; web `deviceKeepsake`). Browser login / paste-token remain the escape hatch.

### 9.9 Who calls what

| Call | Desktop | Web SPA | `web/` Worker | `share/` | `relay/` |
|---|---|---|---|---|---|
| Course list / detail / tags | `ApiClient` | `/api/yanhekt/…` | proxy; Bearer stripped | anonymous `fetchCourse` | — |
| Session list | `getCourseInfo` (auth) | same | proxy; Bearer kept | — | — |
| Session by id | `getSessionDownloadInfo` (download-by-id; anonymous-ok) + `getSessionProgress` (auth, `user_progress`) | `getResumePosition` reads `user_progress` | allowlisted; **Bearer kept** (it carries `user_progress`) | `fetchSession` | — |
| Watch progress PUT | `reportSessionProgress` (watch + Lectures, opt-in) | tail + native-HLS only; the rest rides `/segment` | exact-match `PUT` allowlist | — | piggybacked on `/segment?…&sid=&p=` |
| Public live / search | anonymous-ok | proxy; stripped | stripped | — | — |
| Personal live / private courses / subscribe | auth | proxy; kept | kept | — | — |
| `/v1/user` | `verifyToken` | proxy | kept | — | — |
| Logout | `revokeToken` | proxy | kept | — | — |
| Notes | course notes sync only (`CourseCloudStore`) | `/api/yanhekt/v1/note*` | kept | — | — |
| MinIO upload | `shareService` | `/api/yanhekt/v1/minio/upload` | kept | — | — |
| Video token | `getVideoToken` (anonymous-ok) | — | not allowlisted | — | anonymous mint `id=0` |
| Sign VOD | main-process proxy / LAN relay | — | — | — | `/playlist` `/segment` |
| Live HLS | optional intranet map | **direct CDN** | — | — | — |
| COSS list/get | `shareService` / `shareResolve` | `shareResolve` | — | `resolver.ts` | — |
| CAS | `campusSso/` | `/api/login` | `campusSso.ts` | — | — |

**Desktop layers (2026-11-30).** Every desktop cbiz request goes through `src/main/platform/yanhekt/`: `CbizClient` is the only sender (headers, Bearer policy per §9.3, the developer catalog), `CbizEndpoints` has one method per endpoint with its auth and earlier-term rule in a table at the top, `CourseTerms` decides which courses are from an earlier term, and `LectureSource` holds the source order for courses, sessions, mic tracks and watch positions (its header lists the decisions D1–D8). `ApiClient` composes them; `ShareService` (upload) and `CourseCloudStore` (notes) use `CbizEndpoints`. ESLint refuses a cbiz URL anywhere else in main, except the Developer API console, campus SSO, the intranet table and the catalog's host filter. Media (CDN, mic `.aac`, COSS) is fetched by the video and download services from URLs this layer handed out. Decisions, endpoint table and what each feature passes: [yanhekt-requests.md](yanhekt-requests.md).

**Yanhe 2.0 (aita).** Its JSON goes through `src/main/platform/yanhe2/yanhe2Http.ts` alone (allowlisted read and write paths, the same intranet transport), `Yanhe2Service` in front; ESLint refuses an aita URL elsewhere in main. Layers, answer kinds and routes: [yanhe2-requests.md](yanhe2-requests.md); endpoint contract: [aita-yanhekt.md](aita-yanhekt.md).

---

## 10. Cross-cutting protocols

### 10.1 Yanhekt video signing

Full contract (headers, anonymous vs auth, VOD path encrypt, live unsigned CDN): [§9](#9-yanhekt-api), especially [§9.6](#96-recorded-vod-and-the-cdn). CDN requests **never** send the user Bearer.

### 10.2 Share payload

Canonical: `autoslides/src/shared/shareLink.ts` (copies in `web/` and `share/`, drift group `shareLink`).

| Version | Contents | Status |
|---|---|---|
| v1 | Human title in `t` | **Rejected** on decode |
| v2 | `c`/`s`/`l` ids + `p`/`n`/`h`/`o` images | Current, always accepted |
| v3 | v2 + `t` delta-string timeline | Emitted when a usable slide timeline is included; the desktop stores the previous embed preference for a future share UI |

`t` (v3) = `idx:delta,idx:delta,…` — 0-based index into `h`, integer seconds since the previous cue (first delta is absolute). Reappearances reuse `idx`. Viewer rebuilds `timeline.json` via `@common/shareTimeline`; it is **not** stored on the server. Download-ZIP `timeline.json` is reconstructed the same way.

### 10.3 Slide sidecars (desktop disk; web mirrors the schema)

**`metadata.json`** (`SLIDE_METADATA_VERSION = 2` since 2026-11-20; version 1 files read the same, and the web copy stays on 1): version 2 adds optional `drive.files` (per slide file: `url`, `md5`, `size`, `mtimeMs`, `uploadedAt`, `updatedAt`, `removedAt` set on trash and cleared on restore) and `shares` (`id`, `createdAt`, `longUrl`, `shortUrl?`, `files`, `timeline`), both carried through `writeExtraction` (a fully uploaded folder's current link is recorded in `shares` when the Slides page first sees it, id derived from the link, so each change to the uploaded slides or timeline leaves a new version; the Slides folder row shows the newest with arrows for older ones, copy, shorten (`drive:shortenShare`, stores `shortUrl`), open, and remove (`drive:removeShare`; refused for the last link and for the current one); records follow a re-extracted lecture), and `extraction.extractor: 'share'` for share-link clones. `kind` (`recorded`/`live`) + `trigger` (`auto`/`watch`) drive `isWatchExtraction()`. `edited` is latched only by **human** crop/trash/delete, never by automated post-processing. `reviewed` sets on a ~2s dwell in Slides. All updaters no-op when the file is absent (no backfill). Single writer: `slideMetadataService`; renderer goes through `slideMetadataClient` (JSON-clone first).

**`timeline.json`** (`SLIDE_TIMELINE_VERSION = 1`): append-mostly `events` + `resolutions` map. Builtin recorded uses `video.currentTime`; Qt uses media PTS (`extractor: "qt"`), host stamps `kind: "recorded"` after extract. Live / web-capture / offline leave the file absent. Gaps are first-class (`unstable`, `ai_filtered`, `exclusion`, `manual_trash`). Phase-1/3b duplicates pass `TrashMetadata.duplicateOf` and **relink** the later event to the first-kept file. Missing file = no timeline (no backfill from filenames).

Consumers: Lectures slides strip (`deriveCues`); Slides preview Metadata (`appearancesForFile`); v3 share links.

### 10.4 Legacy Yanhekt note metadata

Previously imported Yanhekt Editor.js notes carry a `code` block with an `autoslides` key (`slides`, `timeline`, `note`). The web editor leaves the document intact; `noteImageShare.ts` reads the optional legacy timeline and lecture IDs to keep generating compatible v3 links. Ordinary image-only shares use v2. Neither app generates these legacy blocks or applies special-group rules anymore.

Desktop Watch Notes are not this document: Obsidian appends `![](<vault-relative path>)` with images under the attachment folder; Notion appends image blocks to the selected page (token stays in main).

---

## 11. Extraction and post-processing

Maths: [technical report](image-analysis-technical-report.pdf). Engineering:

**Stage 1 — SSIM extraction** (`processing/`). One shared pipeline; `useSlideExtraction` / `useTaskQueue` / `useWebCapture` are thin adapters around `slideExtractionManager.run`. Downsampled frames (default 480×270), SSIM in a Worker, double verification before commit. pHash was tried for *core comparison* and removed — do not reintroduce it there. Timeline logs `changeAt` / `confirmedAt`. An empty Yanhekt playlist ([§9.6](#empty-playlists)) fails the task before this pipeline starts.

**Stage 2 — post-processing** (`postProcessing/`), four phases:

1. **Duplicates** — pHash + Hamming, adjacent near-dups.
2. **Exclusion list** — user pHash denylist (logos, intro cards).
3. **AI** — `simple` (2-class) or `distinguish` (3-class: `slide` / `not_slide` / `may_be_slide_edit`). Moves happen **batch-by-batch** so early successes survive a later failure. Distinguish + auto-crop: try in-place crop **before** trash; success keeps the frame (`onItemCropped`, not `onItemRemoved`); failure still trashes as `ai_filtered_edit`.
4. **3b post-crop pHash** — re-hash kept crops against remaining actives (first crop wins); dups trash as `duplicate` (crop-manifest left intact).

Desktop toggles: `enableAIFiltering`, `distinguishMaybeSlide`, `enableAutoCropAIFilteredEdit`, `enableDedupAfterAutoCropAIFilteredEdit` (last two default true; require Distinguish). Web: both crop paths hardcoded on when AI is enabled.

Automated crops call `crop:apply(..., autoCropped=true, isAutomated=true)` → `setCropped` only, never the human `edited` latch.

AI dispatch in watch mode is **arity-based**: 1 image → single-image endpoint + `'live'`-keyed prompt; >1 → batch + `'recorded'`-keyed prompt. Storage keys stay `live`/`recorded`. On desktop, kept frames can then go to the active Obsidian or Notion watch-notes sink.

**Stage 3 — auto-crop detector** (`autoCrop/`). Modes: `canny_then_yolo` (default), `canny_only`, `yolo_only`. YOLO is `onnxruntime-web` single-threaded (no SharedArrayBuffer). Built-in model in `resources/models/`; custom copies to `<userData>/models/` and self-heals to built-in if missing. Developer workspace lab draws a red box in memory — no disk writes.

Downloads and tasks carry the session they were queued with (`SessionSnapshot`, `shared/services/sessionSnapshot.ts`): its stream URLs are what a download fetches, a task's playback tab is built from it, and its course facts fill `metadata.json`. Nothing is looked up by session id afterwards. Live tabs build their stream from the tab's course (`liveStreamOf`).

---

## 12. Gotchas

### Vue proxies cannot cross structured clone

Passing a Vue `reactive` / `ref` (or a nested field taken off one) across `ipcRenderer.invoke`, `Worker.postMessage`, or IndexedDB `put` throws `DataCloneError` **with no main-process log**. A surrounding `try/catch { /* best-effort */ }` makes the write look like a successful no-op — missing `metadata.json`, Export-to-local images-only.

`structuredClone` also throws on a Proxy. Canonical:

```ts
JSON.parse(JSON.stringify(value))
```

Copying a nested field still copies the Proxy: `{ metadata: viewer.resolved.metadata }` is not plain. `JSON.stringify` on a Proxy **works** (enumerable getters) — that is why Drive “Import to ASnote” (stringify content) wrote metadata while “Export to local” (`slideMetadata.write`) did not.

Do not add a new object-valued IPC / worker / IDB write from Vue state without a clone. Swallowing `DataCloneError` as “best-effort” without logging is how this stays invisible.

Known sites that already clone (or were the last place this bit): `slideMetadataClient.recordRecordedExtraction`, `slideTimelineClient.plain()`, `useNotesPublish`, `useShareIndexExport` (metadata was missed once; timeline was already cloned), preload `exportFolderStatus` / `prepareExportFolder`, web `slideStore.recordWatchExtraction`, `autoCropWorkerClient`.

### Sanitizers and the `__` delimiter

`@common/sanitizeFileName` strips `/` `\`. `downloadNaming.sanitizeDownloadName` replaces them with `_`. Both collapse `_{2,}` to `_`. Folder identity uses `__c…s…` as an unforgeable delimiter. **Append the suffix after sanitizing.** Never re-sanitize a string that already has the suffix, or `__` becomes `_` and matching breaks. `downloadService` and `extractionQueueService` must use the **same** sanitizer.

### IndexedDB Blobs on WebKit

See [web slideStore](#6-web--browser-client). ArrayBuffer in, short-lived Blob out. No migration path.

### Manifest retries vs CORS-opaque failures

hls.js reports a challenged relay as a generic network error with no status. `retryNetworkLoad` must `loadSource(hls.url)` for manifest failures; `startLoad()` spins forever on a manifest that never loaded. Drift group `videoErrorRecovery`.

### `direct` relay is a closed gate, not a convenience URL

If `RELAY_PUBLIC_ORIGIN` is set, the web Worker's own `/playlist`+`/segment` must 403. Otherwise anyone can bypass campus-ASN protection with a same-origin URL. `ALLOW_OFFCAMPUS_RELAY: "true"` is an explicit product decision (Worker-to-Worker, relay edge never sees the viewer).

### Anonymous vs authenticated Yanhekt

The matrix is [§9.3](#93-auth-vs-anonymous). Two unauth failure modes: `code: 61101113` (`用户未登录`) on strict endpoints (`/v1/user`, notes, subscription list), versus `code: 0` + `data: []` on session **list** / personal live / private course list. Giving a personal endpoint the `anonymous-ok` rule (desktop `CbizEndpoints`) or stripping Bearer (web) yields empty data or `61101113`, not HTTP 401. Session **detail by id** is anonymous-ok. Index uses it. Desktop course pages use it only for index-fallback rows; `getSessionDownloadInfo` does. `getSessionProgress` is the same URL and must stay authenticated. Copy the allowlists; don't guess.

### Multi-account stale UI

Watch `[isLoggedIn, userId]`, not `isLoggedIn` alone.

### Watch extraction vs Watch Notes

`trigger: 'watch'` folders are incomplete by nature (`isWatchExtraction`). Watch **Notes** are a separate path, gated by post-processing, and on desktop they follow `watchNotesProvider`: Obsidian or Notion. Web has no Watch Notes. The legacy desktop `cloudWatchSyncEnabled` key is discarded without enrolling the user in another provider.

### macOS "Quit and Install"

Closing the window leaves the process in the Dock, so the installer finds the old app still running. The button calls `app:quit` (`app.quit()`), not `window.close()`.

### SMS state dies on reload

Desktop parked CAS jar and web `resumeToken` are both 300s session secrets. Documented volatility, same as the in-memory queues.

### `createApp` / `finalizeApp` order

Any extra router must mount **between** them. A same-path handler registered after `finalizeApp` is dead.

### Demo hash history

History-mode `/demo/live` would render the real app via SPA fallback. Demo is hash-routed and storage-isolated. Build order: main then demo.

### ONNX + asar + Vite

The workers import `onnxruntime-web/wasm` (plain CPU build) and point `ort.env.wasm.wasmPaths` at `../ort-wasm/` beside their own URL, inside app.asar in packaged builds. Vite configs stream `/ort-wasm/*` in dev and copy the `ort-wasm-simd-threaded.{wasm,mjs}` pair once per renderer in prod (duplicate Rollup chunks are dropped). The glue and binary must come from the same build.

OpenCV.js is not bundled into the workers. `vite.renderer.config.ts` serves `/opencv/opencv.js` in dev and copies it to `opencv/` beside `assets/` in prod, and `shared/workers/opencvLoader.ts` runs that one copy for both the auto-crop and the classifier worker (`importScripts` in built classic workers; fetch + indirect eval in dev, where Vite starts module workers). It stays inside asar: a classic script loads from asar like the worker files themselves. Do not `import '@techstark/opencv-js'` in a worker, or the 11 MB script is inlined into that bundle again. The Emscripten Module it creates has a `then` that calls back with itself, so it must never be resolved through a promise (an async function returning it loops forever); the loader hands it out as `{ cv }`.

### Audit overrides

CI `npm audit --audit-level=moderate` is a hard gate. Current pins live in each package's `package.json` `overrides` (and `autoslides/vendor/braces`, the one remaining shim). `scripts/media-tools.mjs` reads the pinned FFmpeg zips with `node:zlib` (`scripts/media-tools/zipMember.mjs`), so there is no unzip dependency. `image-size` is an override to `^2.0.4`, not a vendor: pptxgenjs still asks for `^1.2.1`. Do not `npm audit fix --force`. Drop a pin only after a temporary removal + reinstall proves the in-range latest is patched.

---

## 13. CI, tests, and how to verify a change

### Workflows

| File | Trigger | Jobs |
|---|---|---|
| `.github/workflows/ci.yml` | push `main` + **all PRs** | `autoslides` (lint, tsc, vue-tsc, vitest, **drift**); `workers` matrix `web|share|relay` (typecheck, test, web also `typecheck:web`); `indexer` (typecheck, `node --test`; no crawl, upload or release); `security` matrix all four (`npm audit --json` through `scripts/audit-gate.mjs`: moderate and above fails, except per-package allowances in the matrix, each with its reason and a major-version ceiling); `package` Windows `npm run package` (retry loop for transient Electron downloads) |
| `release.yml` | tag `v*` | Windows NSIS (`make:win`), Linux AppImage/deb (`make:linux`) and macOS arm64 DMG (`make:mac` on `macos-15`: Forge package + ad-hoc re-sign hook + electron-builder DMG with `resources/dmg-background.png` (+ `@2x`, source `dmg-background.html`), converted to LZMA; users strip quarantine themselves in Terminal per README), each after `index-bundle`; signs every installer and creates a draft release |

Node 24 everywhere (`actions/setup-node@v7`; local dev uses nvm 24 as well). Web CI generates types with `npx wrangler types -c wrangler.example.jsonc --strict-vars false` so `SSO_RESUME_KEY` stays `string`.

### Local checklist (match CI)

1. `cd autoslides && npx tsc --noEmit && npx vue-tsc --noEmit && npm run lint && npm test`
2. Touched a Worker: `cd web|share|relay && npm run typecheck && npm test` (web also `npm run typecheck:web`). Touched the indexer: `cd indexer && npm run typecheck && npm test`
3. Touched an Electron↔web copied file: `node scripts/check-drift.mjs` (re-stamp with `--update` after porting)
4. `npm audit --audit-level=moderate` in each touched package — must report 0
5. Smoke the domain you changed (`npm start` / `wrangler dev`). Screenshot-driven UI review is a human pass; do not drive the live app unless asked.

### First-time Worker clone

```bash
cp wrangler.example.jsonc wrangler.jsonc
# web: set domain, SSO_RESUME_KEY (openssl rand -base64 32), optional RELAY_PUBLIC_ORIGIN
#      and service bindings RELAY=yanhekt-proxy, SHARE=autoslides-share
# share: wrangler kv namespace create SHARE_KV
#        wrangler d1 create yanhekt-index --location apac   (filled by indexer/)
# relay: set domain; keep observability off
npm run build && npm run deploy    # web and share; relay has no frontend build
```

Leaving `SSO_RESUME_KEY` unset is valid. Leaving `AI_ORIGIN` unset 503s `/api/ai/*`. Leaving `RELAY` / `SHARE` unbound 503s those routes.

---

## Where to look next

| Need | Start here |
|---|---|
| User walkthrough, screenshots | root [`README.md`](../README.md) |
| Web user/clone guide | [`web/README.md`](../web/README.md) |
| Share encoding + Index privacy | [`share/README.md`](../share/README.md) |
| Yanhekt cbiz / CDN / CAS | this document [§9](#9-yanhekt-api) |
| Yanhekt endpoints AutoSlides does not use yet (from the official web app's bundle) | [`docs/yanhekt-www-endpoints.md`](yanhekt-www-endpoints.md) |
| Yanhe 2.0 (`aita.yanhekt.cn`) API, `/play/` signing, server slides, transcripts | [`docs/aita-yanhekt.md`](aita-yanhekt.md) |
| Relay signing + cache | [`relay/README.md`](../relay/README.md) |
| SSIM / pHash / ML / crop maths | [`docs/image-analysis-technical-report.pdf`](image-analysis-technical-report.pdf) |
| Drift groups | [`scripts/check-drift.mjs`](../scripts/check-drift.mjs) |
| Desktop IPC contract | [`autoslides/src/preload/electronApi.ts`](../autoslides/src/preload/electronApi.ts) |
| Share codec (canonical) | [`autoslides/src/shared/shareLink.ts`](../autoslides/src/shared/shareLink.ts) |
| Web route table | [`web/src/app.ts`](../web/src/app.ts) |
| Relay entry | [`relay/src/index.ts`](../relay/src/index.ts) |
| Watch notes providers | [`autoslides/src/shared/watchNotesProviders.ts`](../autoslides/src/shared/watchNotesProviders.ts), [`watchNotesStore.ts`](../autoslides/src/renderer/features/cloudNotes/watchNotesStore.ts) |
| Onboarding catalog | [`autoslides/src/shared/onboarding.ts`](../autoslides/src/shared/onboarding.ts) |
| Desktop log file | [`autoslides/src/main/infra/logFile.ts`](../autoslides/src/main/infra/logFile.ts) |
| Empty Yanhekt playlist | [`autoslides/src/shared/recordingProblems.ts`](../autoslides/src/shared/recordingProblems.ts) |
| Index API | [`share/src/api/`](../share/src/api/), contract [`share/docs/api.md`](../share/docs/api.md) |
