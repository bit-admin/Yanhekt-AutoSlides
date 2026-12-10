# AutoSlides developer documentation

The root [`README.md`](../README.md) is the desktop user guide; each package also has its own README for users and deployers. This folder is for changing the code. Every page describes the code as it is now; history lives in git.

The tables below are also the list for Developer Docs at [www.yanhekt.org/docs](https://www.yanhekt.org/docs): a row whose first cell links to a Markdown file appears there under its section heading, so a new page needs a row here.

## Start here

| Page | What it covers |
|---|---|
| [overview.md](overview.md) | The five packages and how they fit together, shared conventions, deliberate copies and the drift checker, CI and how to verify a change |

## Packages

| Page | What it covers |
|---|---|
| [desktop.md](desktop.md) | `autoslides/`: processes, packaging, main-process domains, preload and IPC, renderer, features, dependency rules, UI and logging, app updates |
| [slides.md](slides.md) | The slide pipeline (SSIM extraction, post-processing, auto-crop), the Qt Extractor, `metadata.json` / `timeline.json`, share links, Share Slides |
| [media-tools.md](media-tools.md) | The bundled minimal FFmpeg: targets, preparation, verification, updating a pin, licensing |
| [web.md](web.md) | `web/`: Worker routes and proxies, recorded media (signing, caches, progress piggyback), the Index API and share links, sign-in, the SPA, the Connection page, the demo, differences from the desktop |
| [share.md](share.md) | `share/`: the static `/v1` share viewer and Index site |
| [`indexer/README.md`](../indexer/README.md) | `indexer/`: the session crawler, D1 upload and course index release |
| [index-api.md](index-api.md) | The Index API contract |

## Upstream services

| Page | What it covers |
|---|---|
| [yanhekt/api.md](yanhekt/api.md) | Yanhekt (`cbiz.yanhekt.cn`): hosts, envelopes, headers and signatures, auth vs anonymous, ids, payloads, VOD signing, notes, campus CAS |
| [yanhekt/requests.md](yanhekt/requests.md) | How the apps call Yanhekt: request layers, Bearer rules, earlier terms, source order, what each caller passes, watch progress, who calls what |
| [yanhekt/www-endpoints.md](yanhekt/www-endpoints.md) | Every call the official `www.yanhekt.cn` web app makes, including the ones AutoSlides does not use |
| [yanhe2/api.md](yanhe2/api.md) | Yanhe 2.0 (`aita.yanhekt.cn`): sign-in, envelopes, mapping to Yanhekt, endpoints, `/play/` and `/live/` signing, server slides, transcripts |
| [yanhe2/requests.md](yanhe2/requests.md) | How the desktop calls Yanhe 2.0: the one sender, read and write allowlists, answer kinds, routes, adding an endpoint |

## Reference

- [Image Analysis Technical Report](image-analysis-technical-report.pdf) ([LaTeX source](image-analysis-technical-report.tex)): the maths behind SSIM, pHash, ML classification and auto-crop.
- `images/`: README screenshots, produced by `autoslides/scripts/screenshots.mjs` and `process-docs.mjs` (`npm run screenshots:build && npm run docs:images`), plus the app icon.

## Where to look in the code

| Need | Start here |
|---|---|
| Desktop IPC contract | [`autoslides/src/preload/electronApi.ts`](../autoslides/src/preload/electronApi.ts) |
| Every Yanhekt endpoint the desktop calls | [`autoslides/src/main/platform/yanhekt/cbizEndpoints.ts`](../autoslides/src/main/platform/yanhekt/cbizEndpoints.ts) |
| Every Yanhe 2.0 path the desktop may call | [`autoslides/src/main/platform/yanhe2/yanhe2Http.ts`](../autoslides/src/main/platform/yanhe2/yanhe2Http.ts) |
| Share codec (canonical) | [`autoslides/src/shared/shareLink.ts`](../autoslides/src/shared/shareLink.ts) |
| Onboarding catalog | [`autoslides/src/shared/onboarding.ts`](../autoslides/src/shared/onboarding.ts) |
| Command-line commands | [`skills/autoslides-cli/`](../skills/autoslides-cli/SKILL.md) and the `schema` command |
| Web route table | [`web/src/app.ts`](../web/src/app.ts), allowlists in `web/src/lib/yanhektEndpoints.ts` and `yanhe2Endpoints.ts` |
| Index API | [`web/src/routes/courseIndex.ts`](../web/src/routes/courseIndex.ts), search in `web/src/lib/courseIndex/` |
| Recorded media | [`web/src/lib/recordedMedia.ts`](../web/src/lib/recordedMedia.ts), routes in `web/src/routes/recordedMedia.ts` |
| Drift groups and identical copies | [`scripts/check-drift.mjs`](../scripts/check-drift.mjs) |
