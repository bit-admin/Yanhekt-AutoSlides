# `autoslides/`: the Electron desktop app

The desktop app watches Yanhekt and Yanhe 2.0 lectures (live and recorded), extracts their slides, downloads recordings, and drives everything from a command line too. The root [`README.md`](../README.md) is its user guide; this page is for changing it. Related pages: [slides.md](slides.md) (extraction pipeline, sidecars, Share Slides), [media-tools.md](media-tools.md) (bundled FFmpeg), [yanhekt/requests.md](yanhekt/requests.md) and [yanhe2/requests.md](yanhe2/requests.md) (the two request layers).

**Build.** `package.json` name `autoslides`, productName `AutoSlides`, `main` `.vite/build/main.cjs`. Electron Forge + Vite (main and preload bundles are `.cjs`); every installer (macOS DMG, Windows NSIS, Linux AppImage/deb) goes through `electron-builder.yml` on top of a Forge `--prepackaged` tree. `make:mac` (release workflow) builds an uncompressed DMG and `scripts/dmg-lzma.mjs` converts it to LZMA (electron-builder's `dmg.format` does not offer it). `make:mac:local` is the local Mac build: course index bundle, Forge package, DropDMG `AutoSlides` profile, then signs the DMG with the local update key.

---

## Contents

1. [Commands](#1-commands)
2. [Processes and packaging](#2-processes-and-packaging)
3. [Main process](#3-main-process)
4. [Preload and IPC](#4-preload-and-ipc)
5. [Renderer](#5-renderer)
6. [Shared code (`@common`)](#6-shared-code-common)
7. [Features, and what trips newcomers](#7-features-and-what-trips-newcomers)
8. [Dependency rules](#8-dependency-rules)
9. [UI and logging](#9-ui-and-logging)
10. [Gotchas](#10-gotchas)

---

## 1. Commands

```bash
cd autoslides
npm start              # Forge + Vite, hot reload
npm run demo           # DEMO_MODE=1, fabricated data, isolated userData AutoSlides-Demo
npm run lint           # ESLint (incl. domain-boundary import rules) + scripts/check-boundaries.mjs
npm test               # vitest run
npx tsc --noEmit && npx vue-tsc --noEmit
npm run gen:config-schema   # after any AppConfig change (configSchema.test.ts fails when stale)
npm run media:prepare  # pinned FFmpeg for this machine (see media-tools.md)
npm run package        # Forge package
npm run make:mac | make:win | make:linux
npm run make:mac:local # local Mac: index bundle, Forge, DropDMG, sign
npm run screenshots:build && npm run docs:images   # demo-mode captures → ../docs/images
```

### Path aliases

Configured in `tsconfig.json` and every Vite/Vitest config. **`@common` ≠ `@shared`.**

| Alias | Disk |
|---|---|
| `@main/*` | `src/main/*` |
| `@renderer/*` | `src/renderer/*` |
| `@shared/*` | `src/renderer/shared/*` |
| `@common/*` | `src/shared/*` (cross-process) |
| `@features/*` | `src/renderer/features/*` |

Cross-domain imports use aliases; same-domain imports stay relative.

---

## 2. Processes and packaging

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
  Info tab (pages)  |  N playback tabs (kept mounted, inert when hidden)
  Web Workers: slideProcessor, postProcessor, autoCrop, slideClassifier
```

- **Main** (`src/main.ts`): lifecycle, `BrowserWindow`, one `IpcServices` bag, one `registerAllIpcHandlers(services)` call. The packaged app is also its own command line: `cliRun` is computed first and everything GUI-only sits behind `!cliRun` ([§7](#command-line)). The privileged `asmedia://` scheme is registered **before** `app.ready`. Close to tray (`closeToTray`, default on): `close` hides the window unless a quit was requested, so the renderer (where the queues live) keeps running.
- **Preload** (`src/preload/`): one module per domain, composed in `index.ts` ([§4](#4-preload-and-ipc)).
- **Renderer** (`src/renderer.ts`): loads `configStore`, then mounts. No Pinia: module-level `reactive` / `ref` singletons.
- **Guest pages** (browser sign-in, Web Capture, Yuketang) are sandboxed `WebContentsView`s from `main/platform/guestViewManager.ts`, placed by `components/shell/GuestSurface.vue` (`webviewTag` is off). Native views paint above the DOM: UI over the box hides the page behind a snapshot, and `GuestSurface` finds covers by hit-testing on DOM mutations and on transition/animation events, so a CSS-only reveal with neither (an instant `:hover` panel) goes unseen; give such panels a transition. Web Capture uses `src/guestCapturePreload.ts`, sign-in `guestSsoPreload.ts`, menus `guestMenuPreload.ts`.
- **Deep links** `autoslides://course/<id>` and `autoslides://session/<id>` are **navigation only** (any web page can fire one): never add an action that downloads, writes settings or touches files. The scheme is registered at install time only.
- **Demo** (`src/renderer/demo/` + `src/main/demo/`): production never imports it. Inversion of control through `@shared/overrideRegistry` (empty `overrides` object; the demo bootstrap is the only writer; production reads `overrides.x ?? real`). Deleting both `demo/` trees plus the guarded hooks leaves a working real app; `main/demo/demoEnv.ts` is the one allowed production import.

**Packaging.** Forge unpacks native bits from asar (`*.node`, `sharp`, `@img`). ONNX Runtime Web's plain WASM pair (`ort-wasm/`) stays inside app.asar and the workers load it from there. `postPackage` keeps only the Chromium locale packs for the app's languages (`scripts/chromium-locales.mjs`): `en`, `en_GB`, `zh_CN`, `zh_TW`, `ja`, `ko`; Chromium falls back to English for any other system language. Extra resources: the auto-crop detector, model licences, the agent skill, and the pinned FFmpeg bundle in `media-tools` (no FFprobe; [media-tools.md](media-tools.md)). Packaged builds flip Electron fuses (`RunAsNode: false`, `OnlyLoadAppFromAsar: true`, …). The default output folder `~/Downloads/AutoSlides` is TCC-protected on macOS: keep the `postPackage` re-sign and the `NS*UsageDescription` strings; no hardened runtime without a Developer ID. **Mac signing identity:** the re-sign uses the project's self-signed code-signing certificate when one is set (`AUTOSLIDES_MAC_SIGN_IDENTITY`, name or SHA-1 hash; locally `~/.config/autoslides/mac-sign-identity.txt`; in `release.yml` the `MAC_SIGN_P12` / `MAC_SIGN_P12_PASSWORD` secrets, imported into a temporary keychain), else ad-hoc. The same certificate on every release keeps the designated requirement stable, so folder grants and the "AutoSlides Safe Storage" keychain entry survive updates; an ad-hoc identity changes every build. Neither passes Gatekeeper (README's quarantine step stays). Replacing the certificate resets those grants once.

**Optional slide classifier.** Default packages, including CI and release builds, omit `slide-classifier-v1.onnx` (32.1 MiB). Set `AUTOSLIDES_BUNDLE_CLASSIFIER=1` for an offline package (e.g. `AUTOSLIDES_BUNDLE_CLASSIFIER=1 npm run make:mac`). `npm start` uses the tracked model and never downloads it. In packaged builds, main prepares a missing default model in the background after launch if ML is configured, or when the ML setting is saved; actual ML use (the Developer Image Lab included) joins that download or starts it. Custom and bundled models take precedence. The download goes directly to the pinned GitHub v1 release, then through `gh-proxy.org` if needed, and is installed atomically only after checking the pinned size and SHA-256; an attempt gives up after 30 s without bytes. Settings shows whole-percent progress. The model lives under `<userData>/models/`, outside Clear Cache; a successful download removes other pinned `slide-classifier-*.onnx` versions and stage folders left by a crash. The version is pinned (a new model means a new release constant and file name). A deliberate deletion in Settings suppresses launch prefetch until the model is next used, explicitly downloaded, or ML is re-enabled.

---

## 3. Main process

| Domain | Directory | Owns |
|---|---|---|
| infra | `infra/` | `http` + `proxyRouting` (every outbound request), `intranetTransport` (`createIntranetAxios`, agent pool), `ffmpegService`, `sharpService`, `onnxModelService`, `fileDownloadService`, `outputDir`, `logger`, `logFile` |
| platform | `platform/` | `configService` + `config/`, `authService` + `campusSso/` + `devSso/`, `apiClient` + `yanhekt/` (Yanhekt request layer), `yanhe2/` (Yanhe 2.0), `apiHost` (the API host), `indexClient` + `courseIndex/`, `pins/`, `playlists/`, `enrolled/`, `courseCloud/` (Course Sync), `shareService`, `intranetMappingService`, `intranetApiTransport`, `proxyControl`, `guestViewManager`, `windowManager`, `trayService`, `themeService`, `powerManagementService`, `cacheManagementService`, `deepLinkRouter`, `devApiConsole`, `webAppLink`, `cliInstall/`, `agent/` (the AI tab, [§7](#ai-tab)) |
| video | `video/` | `videoProxyService` + `videoProxy/`, `m3u8DownloadService`, `audioDownloadService`, `yanhe2DownloadService`, `yanhe2CaptionSyncService`, `yanhe2SubtitleService`, `slideVideoService` (Make Video), `asmediaProtocol`, posters and thumbnails |
| extraction | `extraction/` | `slideExtractionService`, `slideMetadataService`, `slideTimelineService`, `driveService` (Share Slides uploads), `lectureOutputs`, `yanhe2SlideImportService`, `qtExtractorService`, `extractorHelper/` |
| ai | `ai/` | `llmApiService`, `aiFilteringService`, `aiPromptsService`, `copilotService`, auto-crop and ML model services |
| export | `export/` | `pdfService`, `coverFontService`, `yuketangService`, `obsidianNotesService` + `obsidianPaths`, `notionNotesService` + `notionApi` |
| download | `download/` | app updates: `updateDownloadService`, `inPlaceUpdater`, `windowsAutoUpdater`, `macSparkleUpdater`, signature checks |
| cli | `cli/` | the `yhdl` and `autoslides` commands ([§7](#command-line)) |
| ipc | `ipc/` | the IPC registrars ([§4](#4-preload-and-ipc)) |
| demo | `demo/` | `demoEnv.ts` only |

**Outbound requests.** Every main-process HTTP request goes through `infra/http.ts`: `httpClient` (shared axios instance), `createHttpClient(defaults)`, or `httpFetch` (the fetch API, also handed to the Notion client). ESLint forbids importing axios for values, the global `fetch`, `net.fetch`/`net.request` and `http(s).request/get` anywhere else in main (the two campus probes excepted). Each instance's first interceptor picks the route in `infra/proxyRouting.ts` (registered first, so it runs last, after any intranet rewrite), from Settings → Network → Proxy: two groups of hosts (`*.yanhekt.cn` + `*.bit.edu.cn`, default **no proxy**; everything else, default **system proxy**), each `direct` / `system` (the OS answer from Electron's `resolveProxy`, then `HTTPS_PROXY`/`NO_PROXY`) / `custom` (one http/https/socks URL). Private and loopback addresses, and any request carrying a `Host` that differs from its URL (an intranet rewrite), always connect directly. axios's own environment proxy is always off (`proxy: false`). `platform/proxyControl.ts` applies the same settings to the Chromium sessions with `setProxy`; ffmpeg gets its proxy variables from `childProcessEnv`.

**Intranet route.** `IntranetMappingService` decides the route (`connectionMode` `auto` | `internal` | `external`; `auto` is the default for new installs, and a stored value is never migrated). `infra/intranetTransport.ts` maps a host to a campus IP while keeping the original `Host` (every campus node passes certificate verification). `platform/intranetApiTransport.ts` is the JSON transport shared by the Yanhekt and Yanhe 2.0 request layers and the COSS reads: reads retry after a connection failure; a write is resent only when it was certainly not sent. Campus SSO is not routed.

**Request layers.** Yanhekt JSON goes only through `platform/yanhekt/` (`CbizClient`, `CbizEndpoints`, `LectureSource`, `ApiClient` as the facade; ESLint `CBIZ_BAN`), Yanhe 2.0 JSON only through `platform/yanhe2/yanhe2Http.ts` (ESLint `YANHE2_BAN`, plus `yanhe2Routing.test.ts`). Media (CDN, mic `.aac`, COSS, `/play/`) is fetched by the video and download services from URLs those layers hand out. Details: [yanhekt/requests.md](yanhekt/requests.md), [yanhe2/requests.md](yanhe2/requests.md).

**API host.** Our own services (built-in AI, short links, the online Index) are reached at one host, `api.yanhekt.org` (`platform/apiHost.ts`; a development build may point it elsewhere with `AUTOSLIDES_API_ORIGIN`). `GET /v1/model` (the built-in AI's settings and whether it is paused) needs no sign-in; the Index, short links, cloning from a link and built-in AI runs do.

**Video proxy.** `videoProxyService.ts` keeps one signing session per login token (`Map<loginToken, ProxyAuth>`) so two accounts do not clobber each other; recorded playback re-signs on a 403, live fails over by IP. Proxied m3u8/TS responses always drop upstream cache validators and send `Cache-Control: no-store` (otherwise Chromium's `userData/Cache` fills with hundreds of MB per lecture; hls.js already buffers in memory). Access needs a per-launch secret header (`videoProxy/localAccess.ts`, `X-AutoSlides-Local`) that `installLocalAccessHeader` adds to app-page requests. **Electron allows one `onBeforeSendHeaders` listener per session**: extend that one, never add a second. Main-side readers of proxy URLs (FFmpeg `-headers`) must send the header too. Yanhe 2.0 media goes through the same proxy (`videoProxy/yanhe2Play.ts`), which signs each path at request time.

---

## 4. Preload and IPC

**Contract.** `src/preload/electronApi.ts` (`ElectronAPI`). Each namespace object in a preload module is annotated `ElectronAPI['<ns>']`, so a method added on only one side fails `tsc`. New methods go there and in the preload module, never in `src/vite-env.d.ts` (which only maps the type onto `Window`).

**Namespaces** (`window.electronAPI`): `auth`, `yanhe2`, `config`, `api`, `pins`, `playlists`, `enrolled`, `intranet`, `cli`, `agent`, `deepLink`, `video`, `slideVideo`, `lectures`, `download`, `qtExtractor`, `update`, `extractorHelper`, `slideExtraction`, `dialog`, `powerManagement`, `window`, `shell`, `menu`, `cache`, `app`, `log`, `ai`, `copilot`, `trash`, `crop`, `slideMetadata`, `slideTimeline`, `pdfmaker`, `guestView`, `yuketang`, `autoCrop`, `mlClassifier`, `obsidianNotes`, `notionNotes`, `drive`, `lectureOutputs`, `cloudNotes`. Some names are historical: `cloudNotes` is the Share service only, `trash` is the Slides review operations, `drive` is Share Slides.

Object-valued IPC **must** be JSON-cloned first ([§10](#vue-proxies-cannot-cross-structured-clone)).

**IPC** lives in `src/main/ipc/`: `registerAllIpcHandlers` fans out to one registrar per domain. Services are injected through `IpcServices`; IPC modules never import singletons. `ipc/settingsWriter.ts` is the one writer Settings and the `autoslides config` command share.

**Config.** `ConfigService` + electron-store; types `platform/config/types.ts`, defaults `config/defaults.ts`. `configIpc` broadcasts the full `AppConfig` after every write (`config:onUpdate`). Settings composables write through `electronAPI.config`; everything else reads `configStore`. Startup `repairStoredConfig` resets wrong-typed values (never throws, never wipes); retired keys are deleted in `dropRetiredKeys`. New-install defaults never override stored values.

**Course lists have their own file.** Pins, the enrolled list and course playlists live in `autoslides-courses.json` beside the config, each together with its sync record (`config/courseListStore.ts`); `getConfig()` still returns the lists. Launch moves lists found in the config file; a command-line run only reads them.

**Secrets stay in main** as standalone store keys, never in `AppConfig`, never broadcast: `authToken`, `notionToken` (returned only to the Settings show/hide field), `yanhe2Sessions` (the Yanhe 2.0 JWT and play-signing inputs). Also standalone: `currentSemesterTag`, and the sync records `pinSyncBase`, `enrolledSync` and `playlistSyncBase`. `AppConfig` carries only derived values (`notionConnected`, `yanhe2SessionExpiry`, …).

---

## 5. Renderer

```
renderer/
├── components/     Vue SFCs grouped by domain (course, video, results, lectures, yanhe2, settings, shell, …)
├── features/       composables + domain state (no SFC)
├── shared/         pipelines, workers, stores, i18n, styles, ui
│   ├── processing/        stage 1 SSIM extraction
│   ├── postProcessing/    phases 1–3b
│   ├── autoCrop/          detector client + in-place cropper
│   ├── mlClassifier/      onnxruntime-web client
│   ├── workers/           *.worker.ts
│   ├── orchestration/     extraction + task state machines
│   ├── services/          configStore, rightPanelStore, layoutStore, sessionSnapshot, queues, clients
│   └── styles/            theme.css tokens
└── demo/           deletable screenshot add-on
```

**Stores (singletons):**

- `configStore` (`shared/services/`): reactive `AppConfig`, seeded by `loadConfig()`, kept in sync by `config:onUpdate`. Pages and players read it live. Work does not: each step (playing a task, a download, an extraction, a post-processing run) takes its settings once, when it starts, and keeps them to its end; the renderer's steps read theirs through `stepSettings.ts`. Only the connection to the AI service is read per request, so a corrected key rescues a run. `features/settings/settingTiming.ts` gives every setting its timing (a new one does not compile without), and Save uses it to say when work in progress keeps the old settings.
- `tabStore` (`features/course/`): playback tabs. `activeTabId === null` means the persistent **Info tab**. Manual tabs cap at `maxManualTabs`; task tabs at `parallelTasks`; `isPlaybackTabClosable` is the one close rule.
- `navigationStore` (`features/course/`): the Info tab's page (`NavTarget`: Home, Live, Recorded, Search, Playlist, the Yanhe 2.0 Calendar and Curriculum, Slides, Lectures, Developer, Web Capture, Yuketang, Settings).
- `rightPanelStore`: `task` | `download` | `ai` (the AI tab, [§7](#ai-tab)) | `notes` (the watch-notes panel, `WatchNotesPanel` → `ExternalNotePanel`, with its append queue). Notes takes the AI tab's place while it is available.

**Layout.** Left panel (navigator, Yanhe 2.0 group, Workspace: Slides / Lectures / Developer, opt-in Tools, account bar), main content (Info tab + playback tabs), right panel. Workspace and Tools pages span the main and right columns; browsing, playback and Settings keep three columns, and the right panel auto-hides on Workspace and Tools pages without touching the user's collapse preference. **Every playback tab, hidden page and collapsed rail stays mounted and is `inert`**, so background playback and extraction continue; only the visible player answers keys. `courseSelection` is the single entry point for opening a course or stream. Settings tabs: General, Image Processing, Download & Playback, Network, AI, Add-ons. `showToolsButton` (default off) shows the Tools group (Web Capture, Yuketang). The Developer workspace (Developer Mode) has Image Lab, API, SSO and Playback.

---

## 6. Shared code (`@common`)

Pure TS in `src/shared/`, no Node or Electron IO:

- `crypto.ts`: `VIDEO_MAGIC`, `encryptVideoUrl`, `getVideoSignature`, `addSignatureToUrl`, `getClientSignature` (Node `crypto`). The campus sign-in's payload crypto (AES-ECB, MD5, RSA PKCS#1 v1.5) is separate, in `main/platform/campusSso/casPayloads.ts`; it must match the CAS page byte for byte.
- `apiTypes.ts`: canonical Yanhekt payload models and `CourseRef`. Re-export, never redeclare. The app-level `Course` stays in `features/course/useCourseList.ts`.
- `serviceUrls.ts`: every first-party host and URL. New desktop code and copy never carry a literal host (locale strings take `{host}` / `{email}`). The app calls one host for its own services, `API_ORIGIN` (`api.yanhekt.org`, paths in `API_PATHS`); the other origins are only opened or shown.
- `requestEffect.ts`: which requests write (Yanhe 2.0 GETs can), shared by the transport and the Developer API console.
- `sanitizeFileName.ts`: **not** interchangeable with `downloadNaming.sanitizeDownloadName` ([slides.md](slides.md#sanitizers-and-the-__-delimiter)).
- `lectureNaming.ts` / `lectureVideoNaming.ts`: the `__c<courseId>s<sessionId>` suffix, appended **after** sanitizing.
- `sidecars/metadata/` + `sidecars/timeline/`: `metadata.json` / `timeline.json` types and pure reducers (`deriveCues`, relink, gaps). Main services own the disk.
- `shareLink.ts` / `shareTimeline.ts` / `shareCreation.ts`: share fragments, image URLs, and building a link from uploaded images. Canonical for the copies in `web/` and `share/`.
- `watchProgress.ts` (+ `watchProgress.cases.json`), `courseCloud.ts`, `slideVideo.ts`, `srt.ts`, `yanhe2*.ts` (Yanhe 2.0 rows, caption sync, subtitles), `cliControl.ts`, `onboarding.ts`, `watchNotesProviders.ts`, `recordingProblems.ts` (empty playlist detection), `sessionInput.ts` (session id or link).

---

## 7. Features, and what trips newcomers

- **Dual-stream HLS.** `useVideoPlayer` + `useDualStreamPlayer`: drift sync, one audible stream. A failed stream falls back to the next (screen → camera → room) at the same position, never during a task (`@features/video/streamFallback`, shared with Yanhe 2.0).
- **High-speed playback (up to 16×).** hls.js sizes its buffer in *media* seconds, so its 1× targets leave about 2–4 s of wall-clock runway at 16×, less than one segment fetch. `features/video/hlsConfig.ts` (`recordedBufferLengths`) re-targets each recorded hls.js instance for the element's rate to about 12 s of wall time, capped at 192 media seconds. When an element stops moving anyway, hls.js reports only a non-fatal `bufferStalledError`; `features/video/playbackWatchdog.ts` polls each playing element and, after 4 s without progress, does what a manual seek does: `startLoad(currentTime)` when nothing is buffered ahead, a +0.1 s nudge when data is there, then `recoverMediaError()` after repeated failures. Both the Yanhekt and Yanhe 2.0 players wire it; the web has no port.
- **Yanhekt requests.** Callers pass every fact they hold (a `CourseRef` = course id + term); earlier terms are read only from the signed-in `/v1` session list; "prefer anonymous requests" (default off) omits the Bearer only on endpoints proved to answer without one. [yanhekt/requests.md](yanhekt/requests.md).
- **Yanhe 2.0.** Its own sign-in leg (combined with the Yanhekt sign-in by default), the Calendar and Curriculum pages, a third Search mode, its own player (`Yanhe2PlaybackPage.vue`; streams picked by `type`, never by key), server slides (**Save Slides** into the twin's `slides_*` folder), transcript, captions with per-lecture sync measurement, subtitle downloads, and bookmarks synced with Pinned. Lectures are filed under their Yanhekt twin (registrar `number` = aita `kcwybm`, sessions by start time); a missing twin continues with Yanhe 2.0 titles, never declines. A live class is matched to Yanhekt's broadcast of it instead (its live list, by number and start). **Every new aita request takes the intranet route** through `yanhe2Http.ts`. Contract: [yanhe2/api.md](yanhe2/api.md); request layer: [yanhe2/requests.md](yanhe2/requests.md).
- **Campus SSO and SMS.** `main/platform/campusSso/`. `loginAndGetToken` has three outcomes: token, failure (`reason`), or `smsChallenge`. The live CAS jar is parked in `pendingVerifications.ts` (300 s) and cannot survive a renderer reload. A captcha is detected, never solved; browser sign-in is the escape hatch. Sign-in keeps no trusted-device cookies and sends `trustDevice: false`: BIT has its trusted-device manager switched off (SSO setting `trusted.device.manager`), so the school asks for a code on most sign-ins; the retired `ssoDeviceCookies` key is deleted at launch. When the login page names the USTC risk engine, the password form carries its fields as BIT's page sends them with no engine: `risk_payload` = sealed `{"error":true}`, plus `targetSystem`, `siteId`, `riskEngine=true` (and an empty `captcha_payload` always). BIT has the switch on but the engine is not deployed (the setting `risk.properties.riskSystemUrl` names `/ustc-rba-front/scripts/deviceInfo.js`, and everything under `/ustc-rba-front/` answers 404), so no fingerprint request is made (`casRisk.ts`). Developer → SSO still offers both: its Trusted Device option sends the cookies from the lab's last successful run (memory only) with `trustDevice: true`, and every lab run posts a fingerprint (a fixed desktop-Chrome profile plus a `device` cookie) to `/ustc-rba-front/fp`, to see whether BIT has turned either on. Developer → SSO runs the real flow step by step with secrets redacted in main.
- **Multi-account.** The active account is the `StoredAccount` whose token matches the standalone `authToken` key. Switching changes `userId` but **not** `isLoggedIn`: watch `[isLoggedIn, userId]`. In-flight downloads captured their token at start. Request-cache keys carry the token.
- **Pinned, enrolled list, Course Sync.** `main/platform/pins/` is the only writer of pins (three-way merge per site against a per-account base, Yanhekt subscriptions and Yanhe 2.0 bookmarks). `main/platform/enrolled/` is the only writer of the Recorded grid's enrolled list (one flat list; earlier terms are never dropped). Course Sync (`courseCloudSync`, default on) keeps one empty Yanhekt note per course in the groups `ASenrl` / `ASsubs`, so pins and enrolled courses follow the account across devices and to the web. The same setting covers course playlists (`main/platform/playlists/`, group `ASplay`: one note per playlist and one per course in it); with it off, playlists stay on this computer.
- **Course index.** `main/platform/courseIndex/`: a bundled copy (`vendor/course-index/`) plus downloaded updates (`<userData>/course-index/`, every 6 h, never in a CLI run), decrypted with the app's age identity. `CourseLookup` alone decides local copy vs the online Index (Settings → General → Search) and needs a signed-in account, except `yhdl search`. It is also the only session id → course map.
- **Share Slides.** Uploads and share links on the Slides page; Clone Slides from Link. [slides.md](slides.md#5-share-slides-desktop).
- **Already-done lectures (issue #45).** The course page (single and batch, downloads and Add to Tasks) and the Download panel's session box ask main what a lecture already has (`lectureOutputs:probe`, folders found by their `__c…s…` id block) before queuing (`shared/services/lectureOutputGate.ts`). A finished extraction (metadata records one and the folder has slides) is skipped for tasks and for screen downloads the Qt Extractor would extract; a video without a finished extraction is not downloaded again (the row goes straight to extraction); other downloads skip an existing file. A single lecture asks Skip / Re-extract (Download Again); a batch queues the rest and offers to redo the skipped ones in its summary. Re-extracting moves the old slides folders (with their trash and crop backups) to the system trash first (`lectureOutputs:retire`), so the extractor never appends to an old `timeline.json`; share records follow the lecture to its new folder, upload records do not. Download Again moves the old file to the system trash. Not gated: Yanhe 2.0 rows and the player's download button; the CLI has its own `skipped` / `--force`.
- **Watch notes.** Settings → Add-ons: **Enable Watch Notes** (`watchNotesEnabled`, off by default) stays separate from the provider (`watchNotesProvider`: `off` (default) | `obsidian` | `notion`). Onboarding's provider picker offers Off too. Both players (Yanhekt and Yanhe 2.0, live and recorded) feed it through `useWatchNotes`, and the note's title and ids come from the extraction's own `slides_*` folder name; a task's slides never go to a note. `watchNotesStore` buffers by playback tab until post-processing reports which slides were kept; pending slides are dropped on stop, clear or tab close. Providers write slide images only, append-only; `externalQueueSink` serialises appends, and a failure re-queues and pauses. Obsidian: main owns path authority (the renderer sends only tab id, bytes and a `Slide_*.png` name). Notion: pick mode only, the token stays in main. Mutate through the reactive proxy (`state.entries[tabId]`), never a raw local ref.
- **Lectures.** The local library: media and `.srt` files plus each session's `slides_*` folder; sessions are also seeded from `slides_*` folders that parse to course + session ids **and** have `timeline.json` (they play through Yanhekt HLS). Episode order comes from `sessionOrder.ts` (`compareLectureSessions`), never a plain collator (星期X sorts by pinyin). The player uses `asmedia://` (HTTP 206 Range); the slides strip seeks through `deriveCues`; captions and transcript come from local `.srt`. **Make Video**: for each selected session with a `slides_*` folder that has `timeline.json` and a local screen recording or mic `.aac`, main renders the slides on their timeline with that audio (bundled FFmpeg, x264 VFR + chapters, Opus mono, `@common/slideVideo`) to `<folder>.mp4` beside the folder (type `slides`); the Library plays it in the screen's place when there is no screen recording. **Videos at Once** (in the Make Video options, not saved) makes several at once, one FFmpeg each, because one video's audio runs on a single core: the default is half the cores, at most 4, and no more than a quarter of the memory allows at about 0.6 GB per 1080p video; a higher choice shows a warning. With several at once each x264 gets its share of half the cores (at least 2 threads), which holds fewer frames in memory; one at a time leaves x264's own choice. The strip then shows the batch's overall progress.
- **Classroom mic.** The Yanhekt mic `.aac` is resolved lazily per video ([yanhekt/requests.md](yanhekt/requests.md) D6), downloaded by `audioDownloadService` and proxied at `/audio` on the local proxy for playback. Both players check a mic track for real level movement before offering it (`features/video/micAudioProbe.ts`), because silent full-length tracks are common.
- **Qt Extractor.** Optional C++ CLI, installed and updated as the AutoSlides Extractor Helper ([slides.md](slides.md#2-qt-extractor)).
- **Queues are reload-volatile.** `DownloadService.items`, `PostProcessingService.jobs` and the task queue die on renderer reload **by design**. Do not add persistence without an explicit request. Queued items carry a JSON `SessionSnapshot`. The Download panel can also enqueue from a session id or a Yanhekt session link.
- **Output folder.** Writers create folders through `ensureWritableOutputDir` (`infra/outputDir.ts`), never `mkdir -p`, so an unplugged drive is not recreated as an empty folder. Changing the output folder is refused while anything writes into it (`assertOutputFolderIdle`; renderer `features/download/outputFolderWork.ts`): a new writer outside the existing queues must be counted there. The quit warning uses the same count.
- **Cache management.** Settings → General, **manual only**: `session.clearCache()` + `clearCodeCaches({})`, never a raw unlink of `Cache/` while Chromium runs. Clear Cache also calls `clearLogFiles()` (the stream is open). Cookies, Local Storage, config, models, pins and enrolled lists are not cache; factory reset keeps `<userData>/logs`.
- **Onboarding.** `resolveOnboarding` in `@common/onboarding`. Catalog, each step with the version that introduced it: `legal` (`5.1.0`, `always: true`: leads every run, and triggers What's New by itself only when its `since` is new), `output` (`5.0.0`), `connection` (`5.3.0`), `audio` and `ai` (`5.0.0`), `courseSync` (`5.3.0`; asked before sign-in because the first sync after signing in writes the course notes), `signIn` (`5.0.0`), then `done`. A user whose last completed onboarding predates a step's `since` sees that step. Completing or skipping stamps `lastOnboardingVersion` to `app.getVersion()`; do not backfill that key in migrations.
- **Command line.** <a id="command-line"></a>The packaged app is its own CLI (`<exe> --cli=<name> -- <command>`); the wrapper's name picks the mode: `yhdl` is a terminal tool for Yanhekt only (never writes config, route chosen by its own flags), `autoslides` drives the running app over a local socket (`<userData>/cli.sock`, a named pipe on Windows). Output only through `main/cli/terminal.ts`; `--json` prints exactly one `{ok, data}` / `{ok: false, error}`; exit codes in `cli/errors.ts` are added, never renumbered. `autoslides config` exposes only an allowlist (`cli/app/config.ts`), written through `ipc/settingsWriter.ts`. Installed from Settings → Add-ons → Command Line. The agent skill in `skills/autoslides-cli/` documents every command and must change with them; `schema` is the source of truth. `search --each` searches several keywords in several terms in one run (paced, at most 60 searches) and lists each course once per term, so an agent needs no script.
- **AI tab.** <a id="ai-tab"></a>Runs the user's own Claude Code or Codex, unmodified and with its own sign-in, as `claude -p` or `codex exec` with no terminal (`main/platform/agent/`). Its one action is Build a Playlist. Without a choice, Claude Code is used unless only Codex is found. On macOS, Codex is also looked for inside the ChatGPT app.
  - *Conversation.* `AgentService` holds one conversation in memory and pushes it whole to the renderer (`agent:run`), so it survives a window reload and ends with the app. Each turn is one process: the prompt on stdin, JSON events read by `ClaudeStream` or `CodexStream`; a reply resumes the session.
  - *Folder.* `<userData>/agent` (`agent-dev` in a development build), with a copy of the agent skill and its own `autoslides` wrapper, so the Command Line install is not needed. The environment comes from the user's login shell (`shellEnv.ts`) and is never logged.
  - *Permissions* (`playlistTask.ts`). Nobody can answer a permission question, so what is not allowed is refused: it may search, read courses and change playlists. Pins, settings, downloads and tasks are denied even when the user's own Claude Code settings allow them. The prompt tells it to ask before removing a course or deleting a playlist; that is an instruction, not a check in the app.
  - *Codex's limits.* The same two lists are written to `.codex/rules/` in the agent's folder, which is trusted for each run by argument, so the user's `config.toml` is not changed. An allowed command runs outside Codex's sandbox; a denied one is refused, without a line in the conversation; anything else runs in the read-only sandbox, where `autoslides` cannot reach the app. The user's MCP servers are turned off for the run, as Claude Code's are. The sandbox does let Codex read files outside the folder.
  - *Availability.* It needs a Yanhekt sign-in (signing out stops a run) and Allow Command-Line Control, and is hidden in demo mode. Its link opens the chosen agent in the system's terminal, in the same folder but under the agent's normal permission prompts.
- **App updates.** `updateIpc` reads the latest GitHub release (direct, then `gh-proxy.org`). Every release file has an ed25519 `<file>.sig` from `scripts/update-signing.mjs` (the release workflow signs with the `AUTOSLIDES_UPDATE_SIGNING_KEY` secret). The app checks name, size and SHA-256 against `download/updateSigningKeys.json` after the download and again right before opening the file, so a mirror cannot hand over a different file. A new key goes into that JSON one release *before* it signs anything; never drop the old key in the same release. **Windows** updates in place through electron-updater (`download/windowsAutoUpdater.ts`) when the release has `latest.yml` and a signed `.exe`: the feed is that release's folder on GitHub or the proxy, the ed25519 check runs through `verifyUpdateCodeSignature`, and the silent installer runs from the app's `quit` event (never `quitAndInstall`). **macOS** updates in place through Sparkle 2 (`download/macSparkleUpdater.ts`) when the release has `appcast.xml`, which names the DMG and `.delta` files relative to itself. Sparkle checks each archive's EdDSA signature against `SUPublicEDKey` (the first key in `updateSigningKeys.json`, written into Info.plist by `forge.config.ts`; a key rotation therefore breaks Mac in-place updates for one release). `native/sparkle-bridge/sparkle_bridge.mm` is a Sparkle user driver that reports to the main process, so Sparkle shows no windows of its own; `scripts/sparkle.mjs` pins Sparkle, compiles the bridge against Node's N-API headers and writes the appcast (release.yml makes deltas from up to three earlier Sparkle releases). Both platforms share `download/inPlaceUpdater.ts`. `.deb` and AppImage keep download-and-open.

---

## 8. Dependency rules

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
features/video/             ← features/course/
features/download/          ← features/video/, course/, ai/
features/settings/          ← features/platform/, ai/
features/cloudNotes/        ← features/course/
features/lectures/          ← features/course/, video/
features/yanhe2/            ← features/video/
```

Enforced by ESLint `no-restricted-imports` (`featureBoundaryRule` in `eslint.config.mjs`, which explains each whitelisted edge) and `scripts/check-boundaries.mjs`. A new `features/` folder must be listed there; a new lint error is a real boundary violation.

---

## 9. UI and logging

Theme is **ink on paper** (`renderer/shared/styles/theme.css`): warm paper and near-black ink; `--accent` **is** the ink. Hue is allowed in three roles only: `--control-accent` (value-reporting controls such as checkboxes, progress and links; never a button fill), status (`--danger` / `--success` / `--warning`), and `--illustration-accent` on the Home drawing. One filled `.btn--primary` per surface. Every colour is a token; no coloured `border-left` bars; no per-component dark-mode media queries (`theme.css` swaps via `prefers-color-scheme`; JS that must re-read a token uses `onColorSchemeChange()` from `@shared/utils/prefersDark`). Z-index through `--z-*` tokens; dialogs through `modal.css` and `v-dialog`.

Logging: `createLogger(namespace)` (`@main/infra/logger` / `@shared/utils/logger`); `no-console` is linted. Console: `debug`/`info` are dev-only; `warn`/`error` always. Disk: `<userData>/logs/autoslides.log` (`logFile.ts`), 5 MB × 3: `warn`/`error` always, `debug`/`info` only while Developer Mode is on. Renderer lines go through `log:write` as a string; `redactLogText` (`@common/logFormat`) masks tokens, Bearer/cookie values, passwords, JWTs and mobile numbers, because logs get pasted into public issues. Settings → General → Developer Mode shows the path. Do not `rm` the directory while the stream is open.

---

## 10. Gotchas

### Vue proxies cannot cross structured clone

Passing a Vue `reactive` / `ref` (or a nested field taken off one) across `ipcRenderer.invoke` / `window.electronAPI.*`, `Worker.postMessage`, or IndexedDB `put` throws `DataCloneError` **with no main-process log**. A surrounding `try/catch { /* best-effort */ }` makes the write look like a successful no-op (a missing `metadata.json`, an images-only export). Clone at the boundary:

```ts
JSON.parse(JSON.stringify(value))
```

`structuredClone` also throws on a Proxy. Copying a nested field still copies the Proxy: `{ metadata: viewer.resolved.metadata }` is not plain. `JSON.stringify` on a Proxy **works** (enumerable getters), which is why the same object can succeed through one path and fail through another. `renderer/shared/services/ipcClone.test.ts` feeds IPC clients reactive state through a structured-cloning bridge; add a new IPC client there. Never swallow `DataCloneError` as "best-effort" without logging.

### macOS "Quit and Install"

Closing the window leaves the process running (tray / Dock), so an installer would find the old app still running. Update buttons call `app:quit` (`app.quit()`), not `window.close()`.

### ONNX + asar + Vite

The workers import `onnxruntime-web/wasm` (plain CPU build) and point `ort.env.wasm.wasmPaths` at `../ort-wasm/` beside their own URL, inside app.asar in packaged builds. Vite configs stream `/ort-wasm/*` in dev and copy the `ort-wasm-simd-threaded.{wasm,mjs}` pair once per renderer in prod. The glue and binary must come from the same build.

OpenCV.js is not bundled into the workers. `vite.renderer.config.ts` serves `/opencv/opencv.js` in dev and copies it to `opencv/` beside `assets/` in prod, and `shared/workers/opencvLoader.ts` runs that one copy for both the auto-crop and the classifier worker. Do not `import '@techstark/opencv-js'` in a worker, or the 11 MB script is inlined into that bundle again. The Emscripten Module has a `then` that calls back with itself, so it must never be resolved through a promise (an async function returning it loops forever); the loader hands it out as `{ cv }`.

### Latest-request guard

Wherever an answer can arrive after an account switch, a sign-out or a newer request, use `createLatest()` (`@shared/utils/latest.ts`) and check it before writing rows, errors **and** loading flags.
