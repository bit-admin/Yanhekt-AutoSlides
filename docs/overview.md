# AutoSlides: repository overview

This monorepo holds five independently installed packages: no root `package.json`, no npm workspaces. This page is the map: what each package is, how they talk to each other, and the conventions they share. Each package has its own page under [`docs/`](README.md); user-facing walkthroughs live in the root [`README.md`](../README.md) (desktop) and in each package's own README.

| Package | Path | Runtime | Public host | Developer page |
|---|---|---|---|---|
| Desktop app | [`autoslides/`](../autoslides/) | Electron (Forge + Vite) + Vue 3 | GitHub Releases | [desktop.md](desktop.md) |
| Web client | [`web/`](../web/) | Cloudflare Worker (Hono) + Vue 3 SPA; also the Index API (D1) and share links (KV) | [www.yanhekt.org](https://www.yanhekt.org) | [web.md](web.md) |
| Share / Index | [`share/`](../share/) | Static Cloudflare Worker (no code), two React SPAs | [share.yanhekt.org](https://share.yanhekt.org), [search.yanhekt.org](https://search.yanhekt.org) | [share.md](share.md) |
| Session indexer | [`indexer/`](../indexer/) | Node CLI + SQLite (no sign-in), uploads to Cloudflare D1 | GitHub Actions | [`indexer/README.md`](../indexer/README.md) |

Commands always run **inside** the package directory (`cd autoslides && npm test`), never from the repo root, except the drift checker and the audit gate.

---

## Contents

1. [Repository layout](#1-repository-layout)
2. [How the packages fit together](#2-how-the-packages-fit-together)
3. [Conventions every package shares](#3-conventions-every-package-shares)
4. [Deliberate copies and the drift checker](#4-deliberate-copies-and-the-drift-checker)
5. [CI and how to verify a change](#5-ci-and-how-to-verify-a-change)

---

## 1. Repository layout

```
.
├── autoslides/          Electron desktop app (no package README; the root README is its user guide)
├── web/                 Browser client: Worker (`src/`, also the Index API and share-link API) + Vue SPA (`frontend/`)
├── share/               Share viewer (`src/`, React) + Index site (`site/`, React), served by a static Worker
├── indexer/             Node CLI: crawls Yanhekt sessions by id into SQLite, uploads to D1, publishes the course index
├── skills/autoslides-cli/   Agent skill for the command line, shipped inside the desktop app
├── scripts/             Cross-package glue: check-drift.mjs + drift-manifest.json, audit-gate.mjs
├── docs/                Developer documentation (start at docs/README.md), README screenshots in docs/images/
├── .github/workflows/   ci.yml, release.yml, indexer.yml, ffmpeg-minimal.yml
├── README.md            Desktop user guide
└── LICENSE              Apache-2.0
```

Worker config is split on purpose:

- Tracked template: `wrangler.example.jsonc` (comments, binding *names*, dummy domain).
- Gitignored live file: `wrangler.jsonc` (custom domain, KV/D1 ids, secrets).

`web/` and `share/` each gitignore `wrangler.jsonc`, their build output and `.wrangler/`. `web/` also gitignores the generated `worker-configuration.d.ts` (CI regenerates it from the example config).

---

## 2. How the packages fit together

```
                    ┌──────────────────────────────────────┐
                    │            autoslides/               │
                    │  Electron: UI + local HLS proxy +    │
                    │  slides_* folders on disk            │
                    └──────────┬─────────────┬─────────────┘
                               │             │ opens share links
                               │ local       │ and the Index site
                               │ 127.0.0.1   ▼
                               │        ┌────────────┐
                               │        │  share/    │  share.yanhekt.org  /v1 viewer
                               │        │  static    │  search.yanhekt.org / Index site
                               │        └─────┬──────┘
                               │              │ /api/share/*, /api/index/* (routes)
                               ▼              ▼
             Yanhekt  cbiz / cvideo / coss.yanhekt.cn      Yanhe 2.0  aita.yanhekt.cn
                               ▲                                  ▲
                    ┌──────────┴──────────┐                       │
                    │       web/          │  www.yanhekt.org ────┘
                    │  Worker + Vue SPA   │  /api/yanhe2/*
                    │  KV + D1            │
                    └─────────────────────┘
                      /api/yanhekt/*  catalog, login, notes
                      /hls/*  recorded HLS, signed here (Cache API)
                      /api/index/*  Index API;  /api/share/*  share links
```

For our own services the desktop app calls one host, `api.yanhekt.org` (not drawn): the built-in AI, short links and the Index API. Share links and the Index site still open on their own hostnames. The desktop app also talks to Yanhe 2.0 (`aita.yanhekt.cn`) directly from its main process. `indexer/` is not drawn: it runs on GitHub Actions (or your own machines), reads Yanhekt by id without a sign-in, and writes the D1 database that the web Worker's Index API reads plus the encrypted per-term files the desktop app downloads.

Two upstream services, two API references:

- **Yanhekt** (`www.yanhekt.cn`, API on `cbiz.yanhekt.cn`): [yanhekt/api.md](yanhekt/api.md), and how the apps call it in [yanhekt/requests.md](yanhekt/requests.md).
- **Yanhe 2.0** (`aita.yanhekt.cn`, code name `yanhe2`): [yanhe2/api.md](yanhe2/api.md) and [yanhe2/requests.md](yanhe2/requests.md).

### Playback

| Stream | Desktop | Web |
|---|---|---|
| **Yanhekt live** | Direct CDN URLs (optional campus-intranet IP mapping + NIC bind) | Direct CDN URLs (CORS-open). No relay. |
| **Yanhekt recorded** | Main-process HTTP proxy on `127.0.0.1` (`videoProxyService`). Signs path + query, rewrites the playlist so segments stay on localhost. The `loginToken` in the local URL is a **per-account cache key**, not forwarded to Yanhekt. | The web Worker signs and streams it itself: same-origin `GET /hls/playlist.m3u8`, `GET /hls/segment`, with a shared anonymous video token and a per-PoP VOD cache ([web.md](web.md#recorded-media)). |
| **Yanhe 2.0** | The same local proxy signs each `/play/` path at request time and adds the Bearer for `/live/` | Not played on the web |

### Slides

| | Desktop | Web |
|---|---|---|
| Pixels | `slides_*` folders on disk (PNG) | IndexedDB `ArrayBuffer` (field still named `blob`) |
| Provenance | colocated `metadata.json` | same schema, stored on the folder record |
| Timeline | colocated `timeline.json` | reconstructed for share; in memory during watch |
| Export | PDF (PDFKit) / PPTX; Watch Notes append kept slides to Obsidian or Notion | PDF (`pdf-lib`) / ZIP (`fflate`) |
| Sharing | Slides → **Share Slides**, **Clone Slides from Link** | Notes builds image share links |

Pipeline, sidecars and share links: [slides.md](slides.md).

### Identity

Both clients speak campus CAS (`sso.bit.edu.cn`) and then hold a Yanhekt **32-hex** login token ([yanhekt/api.md §8](yanhekt/api.md#8-campus-cas)). The desktop parks a live CAS cookie jar in memory for an SMS second factor (300 s); the web cannot park a Worker isolate across minutes of SMS, so it AES-GCM-seals the half-finished flow into a `resumeToken` the SPA posts back. Both states are session secrets and die on reload, by design, like the desktop's in-memory queues.

Both clients can also hold a Yanhe 2.0 JWT, minted by a second CAS leg in the same sign-in (or a browser sign-in, or a paste). The desktop keeps it in main; the web keeps it in the browser, as aita's own site does.

### Share and Index

- **`/v1` viewer** (`share/`, API in `web/`) opens share fragments that name every slide image by its full md5. Titles are read from Yanhekt at view time, slide images from the public COSS bucket `images` on `coss.yanhekt.cn`. The desktop makes links from the Slides page and clones any link; web Notes has its own client.
- **Index API** (`/api/index/*`, in `web/`) and **Index site** (`share/site/`, on the search hostname) search the course catalogue that `indexer/` crawls into D1 `yanhekt-index`. Yanhekt's own search covers only the current term; the Index covers earlier terms too. The desktop also ships the index as encrypted per-term files and can search a local copy.

---

## 3. Conventions every package shares

### Node, tests, types

- Node **24** in CI and locally (the indexer needs ≥ 22.18 for type stripping and `node:sqlite`).
- **Vitest**, `environment: 'node'`. Tests import from `'vitest'` explicitly, so `tsc` needs no extra `types`.
- `npm test` / `npm run typecheck` in every package. Vue packages also run `vue-tsc` (`npx vue-tsc --noEmit` in `autoslides/`, `npm run typecheck:web` in `web/`).
- `npm audit` must report 0 at moderate and above in `autoslides/`, `web/`, `share/`. CI runs it through `scripts/audit-gate.mjs`, with any per-package allowances listed in `ci.yml` (each with its reason and a major-version ceiling). Prefer a targeted `overrides` entry; never `npm audit fix --force` (it has tried to downgrade Electron Forge and pptxgenjs). Drop a pin only after a temporary removal + reinstall proves the in-range latest is patched, and check the resolved tree (`npm ls`) as well as the audit: a nested override also reaches deeper dependencies, so removing one can leave another applying where it breaks.

### Worker config

| Package | `name` in wrangler | `main` | Bindings and vars |
|---|---|---|---|
| `web/` | `autoslides-web` | `src/index.ts` | `ASSETS`; optional `YANHEKT_DB` (D1 `yanhekt-index`, read-only) and `SHARE_KV` (short links); optional service binding `AI_SERVICE` (builtin AI Worker); vars `SSO_RESUME_KEY`, `INDEX_TERMS`; path routes `search.<zone>/api/index/*` and `share.<zone>/api/share/*` |
| `share/` | `autoslides-share` | none (assets only) | none; custom domains `share.<zone>` and `search.<zone>` |

`web/` pins `placement.region` to `aws:ap-east-1` (Hong Kong, closest to the Yanhekt origin and to the D1 primary). `web/` needs `compatibility_flags: ["nodejs_compat", "enable_request_signal"]`: campus SSO's phone lookup uses RSA **PKCS#1 v1.5** through `node:crypto` (Web Crypto only does OAEP), and upstream fetches are tied to the request's abort signal.

Observability is **off** on `web/`: recorded URLs carry `t=` login tokens in the query string, and the web Worker logs nothing about sign-in.

### Product names are per surface (owner rulings)

Do not unify these. Code ids stay frozen.

| Concept | Desktop UI | Web UI | Frozen code id |
|---|---|---|---|
| Sharing slides | **Share Slides** / 分享幻灯片, **Clone Slides from Link** / 从链接克隆幻灯片 on the Slides page (the UI never says "Drive"; code keeps `drive`) | **Notes** / 笔记 | web `/notes`; desktop `drive`, `cloudNotes` (Share only) |
| Course pin | **Pinned** / 置顶 | **Subscribed** | desktop local pins vs web subscriptions |
| Slide review | **Slides** / 课程幻灯片 | **Slides** | `slides-review` |
| Public catalog | **Public Index** / 公共索引 (menu link to the Index site) | (Index site) | — |

Retired user-visible names: "Results View", "Cloud Notes", "Cloud Index", "Drive". Do not put them in new copy. Legacy Yanhekt note groups `ASnote` and `ASuser` are ordinary folders in web Notes; neither app provisions or repairs them.

### UI copy

- **Title Case** for nav, menus, modal titles, buttons, field labels.
- **Sentence case** for descriptions, placeholders, helper text, chips, status.
- Ellipsis is the character `…` (`U+2026`), never `...`.
- Small words (`a`, `an`, `the`, `to`, `of`, `for`, `and`, `or`, `in`, `on`) stay lowercase in titles unless first or last.
- Desktop English is British (`-ise`). Desktop locales: en, zh, ja, ko; web: en, zh.

### Commits and versions

Commit subject: `<NN.NN> <area>: <description>` (e.g. `24.52 docs: …`); take the next patch number from `git log`. The desktop version in `autoslides/package.json` is independent of that counter. GitHub release tags are `v<version>`. License: Apache-2.0.

### Numeric Yanhekt ids

List and detail payloads return `course_id` / `session_id` / live ids as **numbers** at runtime. Router params and `Map` keys are strings. Wrap with `String(...)` at every handoff (route params, lookups, snapshot joins). A bare `===` against a string param silently misses.

### Canonical titles

The canonical Chinese course `title` is the only title that becomes bytes (folder and file names, `metadata.json`, note titles, uploads). English is display only (`courseDisplayTitle()`, `usableEnglishTitle()`; `name_en` is teacher-entered and can be dirty).

---

## 4. Deliberate copies and the drift checker

**No package imports another package's source.** Each one deploys on its own, and a third party should be able to clone `web/` or `share/` without the Electron tree. Code that must behave the same in two places is copied instead: adapted per runtime where needed, byte for byte where it must match exactly.

The cost of copies is silent rot. Root script:

```bash
node scripts/check-drift.mjs            # CI: fail if a group's sides changed unevenly, or an identical copy differs
node scripts/check-drift.mjs --update   # re-stamp AFTER porting (or a conscious decision not to)
```

**Groups** (adapted copies): each group lists its sides, one per package, and a side lists only the files that hold the copied logic. A group is in sync when **no** side changed or **every** side changed since the manifest was stamped. Hashes live in `scripts/drift-manifest.json`; the list of groups is `GROUPS` in [`scripts/check-drift.mjs`](../scripts/check-drift.mjs), the source of truth. They cover:

- **Share links:** `shareLink`, `shareTimeline` (desktop ↔ web ↔ share), `academicTerm` (desktop ↔ share).
- **Slide pipeline:** SSIM change detection, the interval table, post-processing phases 1–3b and the post-processor worker (desktop renderer ↔ web), `slideMetadataTypes`, `sanitizeFileName`.
- **Playback and requests:** `videoErrorRecovery`, `requestCache`, `watchProgress`, `watchedPositions`, `displayNames`.
- **Account sync:** Course Sync (`courseCloud`, `courseCloudPlan`, `courseCloudStore`), enrolled list, pins ↔ web Subscribed (`pinSync`, `pinSyncPlan`, `pinSnapshots`).
- **Yanhe 2.0 on the web:** bookmarks, slides, transcript, caption sync, search, course parsing.
- **Search:** the desktop's local course-index search ↔ the web Worker's `lib/courseIndex/searchRank.ts`.
- **Signing:** `yanhektCrypto`, the signing code only: `autoslides/src/shared/crypto.ts` ↔ `web/src/lib/yanhektSignature.ts`.

**Identical copies** (`IDENTICAL` in the same script; edit the source, then copy it over): `streamFallback.ts`, `workerRequests.ts` and `watchProgress.cases.json` (desktop → web); `indexer/src/grams.ts`, `d1model.ts`, `sql.ts` → `web/src/indexer/` (the Index search must split text exactly as the indexer wrote it, and its tests seed D1 through the indexer's own upload statements); `grams.ts` → `share/src/indexer/` and the web Worker's `searchParams.ts` → `share/src/lib/courseIndex/` (the Index site's query helpers); share's `shareLink.ts` → `web/src/lib/` (the shorten check); `indexer/src/clientIndex.ts` and `grams.ts` → `autoslides/src/main/platform/courseIndex/`.

Golden MD5 vectors (asserted in desktop `crypto.test.ts`, web `yanhekt.test.ts`; `indexer/src/yanhekt.test.ts` pins the hardcoded client signature the indexer sends):

- Client signature `md5(VIDEO_MAGIC + "_v1_undefined")` → `72b77856f6df3f563ab6e658631cac3d`
- Path hash `md5(VIDEO_MAGIC + "_100")` → `c3d47d7b3aa8caf2983b313cb6cd142f`

`VIDEO_MAGIC` is `1138b69dfef641d9d7ba49137d2d4875`. The literal suffix `"undefined"` on the client signature is mandatory; it is not a missing value. `web/` computes MD5 with `node:crypto` (the Worker runs with `nodejs_compat`); `indexer/` hardcodes the constant client signature.

---

## 5. CI and how to verify a change

### Workflows

| File | Trigger | Jobs |
|---|---|---|
| `ci.yml` | push to `main` + **all PRs** | `autoslides` (lint, tsc, vue-tsc, vitest, native Linux media-tools check, **drift**); `workers` matrix `web` / `share` (typecheck, test; web also generates wrangler types, runs `typecheck:web` and builds the main site, the demo and the WebVPN edition); `indexer` (typecheck, test; no crawl, upload or release); `security` matrix of the three npm packages (`npm audit --json` through `scripts/audit-gate.mjs`); `package` (Windows `npm run package`, with a retry loop for transient Electron downloads) |
| `release.yml` | tag `v*` | Windows NSIS (`make:win`), Linux AppImage/deb (`make:linux`) and macOS arm64 DMG (`make:mac`, plus the Sparkle appcast), each after fetching the course index bundle; then signs every release file and creates a draft release |
| `indexer.yml` | daily, and by hand | the course index release chain ([`indexer/README.md`](../indexer/README.md)) |
| `ffmpeg-minimal.yml` | by hand | builds and checks the minimal FFmpeg for all three targets; with a tag, publishes it ([media-tools.md](media-tools.md)) |

Web CI generates types with `npx wrangler types -c wrangler.example.jsonc --strict-vars false`, so `SSO_RESUME_KEY` stays `string`.

### Local checklist (matches CI)

1. `cd autoslides && npx tsc --noEmit && npx vue-tsc --noEmit && npm run lint && npm test` (vue-tsc catches `.vue` errors tsc misses; lint includes the boundary check).
2. Touched a Worker: `cd web|share && npm run typecheck && npm test` (web also `npm run typecheck:web && npm run build`). Touched the indexer: `cd indexer && npm run typecheck && npm test`.
3. Touched a copied file: port it, `node scripts/check-drift.mjs`, then `--update`.
4. `npm audit` in each touched package must report 0 through the gate.
5. Smoke the domain you changed (`npm start` / `wrangler dev`). UI review is a human pass on the running app.

### First-time Worker clone

```bash
cp wrangler.example.jsonc wrangler.jsonc
# web:   set the domain, SSO_RESUME_KEY (openssl rand -base64 32), optional AI_SERVICE binding
#        wrangler kv namespace create SHARE_KV
#        wrangler d1 create yanhekt-index --location apac   (filled by indexer/)
#        set INDEX_TERMS and the two path routes onto share's hostnames
# share: set the two custom domains (assets only, no bindings)
npm run build && npm run deploy
```

Leaving `SSO_RESUME_KEY` unset is valid (second-factor accounts degrade to token paste). Leaving `AI_SERVICE`, `YANHEKT_DB` or `SHARE_KV` unbound 503s the routes that use it.
