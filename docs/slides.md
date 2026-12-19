# Slides: extraction, post-processing, sidecars, sharing

How a lecture becomes a folder of slides, what is written beside them, and how slides are shared. The desktop is the reference implementation; the web runs the same pipeline in Web Workers (drift-checked copies, [overview §4](overview.md#4-deliberate-copies-and-the-drift-checker)). The maths (SSIM, pHash, ML, auto-crop) is in the [Image Analysis Technical Report](image-analysis-technical-report.pdf); this page does not re-derive it.

---

## Contents

1. [Extraction pipeline](#1-extraction-pipeline)
2. [Qt Extractor](#2-qt-extractor)
3. [Sidecars](#3-sidecars)
4. [Share links](#4-share-links)
5. [Share Slides (desktop)](#5-share-slides-desktop)
6. [Gotchas](#6-gotchas)

---

## 1. Extraction pipeline

**Stage 1: SSIM extraction** (`renderer/shared/processing/`). One shared pipeline; `useSlideExtraction`, `useTaskQueue` and `useWebCapture` are thin adapters around `slideExtractionManager.run`. Downsampled frames (default 480×270), SSIM in a Worker, double verification before commit, one frame at a time. Slide comparison is **SSIM only**: pHash was tried for the core comparison and removed; do not reintroduce it there. The timeline logs `changeAt` / `confirmedAt`. An empty Yanhekt playlist ([yanhekt/api.md §6](yanhekt/api.md#empty-playlists)) fails the task before this pipeline starts.

**Stage 2: post-processing** (`renderer/shared/postProcessing/`), four phases:

1. **Duplicates**: pHash + Hamming filter on adjacent near-duplicates, confirmed with SSIM against the folder's `extraction.ssimThreshold`.
2. **Exclusion list**: the user's pHash denylist (logos, intro cards).
3. **AI**: `simple` (2-class) or `distinguish` (3-class: `slide` / `not_slide` / `may_be_slide_edit`), through an LLM or the local ML classifier. Moves happen **batch by batch**, so early successes survive a later failure. Distinguish + auto-crop: try an in-place crop **before** trashing; success keeps the frame (`onItemCropped`, not `onItemRemoved`); failure still trashes it as `ai_filtered_edit`.
4. **3b, post-crop pHash**: re-hash kept crops against the remaining slides (first crop wins); duplicates are trashed as `duplicate` (crop manifest left intact).

Desktop toggles: `enableAIFiltering`, `distinguishMaybeSlide`, `enableAutoCropAIFilteredEdit`, `enableDedupAfterAutoCropAIFilteredEdit` (the last two default true and require Distinguish). Web: both crop paths are always on when AI filtering is enabled; phase 3 batches by 4 only for Yanhe 2.0 server-slide folders.

Automated crops call `crop:apply(…, autoCropped = true, isAutomated = true)`, which sets `cropped` only, never the human `edited` latch.

AI dispatch in watch mode is **arity-based**: one image → single-image endpoint + the `'live'`-keyed prompt; more → batch + the `'recorded'`-keyed prompt. Storage keys stay `live` / `recorded`. Every prompt must show the JSON reply the app reads (`@common/aiPromptGuard`); the words in prose do not count. The single prompt needs `{"classification": "<label>"}` for each class, the batch prompt a reply object starting at `"image_0"` and an `"image_N": "<label>"` value for each class (classes: `slide`, `not_slide`, plus `may_be_slide_edit` with Distinguish on). Settings refuses to save a prompt without them (all LLM services), and main sends the default instead of a stored prompt that lacks them. On desktop, kept frames can then go to the active Obsidian or Notion watch-notes sink.

**Stage 3: auto-crop detector** (`renderer/shared/autoCrop/`). Modes `canny_then_yolo` (default), `canny_only`, `yolo_only`. YOLO runs on `onnxruntime-web/wasm`, single-threaded (no SharedArrayBuffer). Built-in model in `resources/models/`; a custom model is copied to `<userData>/models/` and falls back to the built-in one if missing. The Developer Image Lab draws its box in memory, with no disk writes.

**Worker requests always end** (`shared/workers/workerRequests.ts`, byte-identical on the web): 60 s, 180 s for model init, no limit for pHash (bulk work).

**Queues and snapshots.** Downloads and tasks carry the session they were queued with (`SessionSnapshot`, `shared/services/sessionSnapshot.ts`): its stream URLs are what a download fetches, a task's playback tab is built from it, and its course facts fill `metadata.json`. Nothing is looked up by session id afterwards. Live tabs build their stream from the tab's course (`liveStreamOf`). Orchestration: `taskCoordinator.ts` (abortable start), `extractionMachine.ts` + `extractionOrchestrator.ts` (single writer). Cancelling a download aborts its post-processing.

**Yanhe 2.0 in the player.** Recorded and live classes extract from the screen stream through the same composable (`useSlideExtraction` with `resolveLecture`; the mode is read at each start, since one tab can go from live to recorded). A live class is filed as Yanhekt's own live extraction of it, `…__c<course>s<session>l<live>`. One Yanhekt is not broadcasting has no `l<live>` to keep it apart from the recording, so its name ends in `_直播` and leaves the session id out (`slides_<course>_<session>_直播[__c<course>]`).

**Other sources.** Yanhe 2.0 **Save Slides** writes the server's slide images into the Yanhekt twin's folder through the task queue as an external task (all or nothing, `extractor: 'yanhe2'`, `timeline.json` with no offset). Web Capture extracts from any page in its guest view, without sidecars.

---

## 2. Qt Extractor

An optional C++ CLI that extracts from a downloaded screen recording. It runs only when `qtExtractor.autoRunAfterDownload` is on **and** a verified binary exists. Whether a row is extracted is decided when it is added; the SSIM threshold and downsampling are read when its extraction starts. Flags: `--json --compatible [--write-timeline if ≥ 2.0.0] --video --output --ssim-threshold --enable-downsampling --downsample-width --downsample-height --chunk-size 100`. Never `--phash-*` / `--ml-classify` / `--jpeg-quality` (post-processing is ours). `--compatible` emits `Slide_*.png`. The host stamps `kind: "recorded"` after success. A run settles on `close`, not `exit`.

It is installed and updated as the **AutoSlides Extractor Helper** (`main/extraction/extractorHelper/`): manifest from `releases/latest/download/…` (no GitHub API), size + SHA-256 checked, and `--version --json` must match. Resolution order: a set path, then the helper, then the app's own locations.

---

## 3. Sidecars

**`metadata.json`** (`SLIDE_METADATA_VERSION = 2` on desktop; version 1 files read the same, and the web copy stays on 1). Single writer: `slideMetadataService` in main; the renderer goes through `slideMetadataClient` (JSON-clone first). Fields that matter:

- `source` (course and session facts, including `courseNumber`, the registrar number, for Yanhekt and Yanhe 2.0 alike) and `extraction` (`extractor`: `builtin`, `qt`, `yanhe2`, or `share` for a clone).
- `kind` (`recorded` / `live`) + `trigger` (`auto` / `watch`) drive `isWatchExtraction()`.
- `edited` is latched only by **human** crop, trash or delete, never by automated post-processing. `reviewed` is set after a ~2 s dwell in Slides.
- Version 2 adds `drive.files` (per slide file: `url`, `md5`, `size`, `mtimeMs`, `uploadedAt`, `updatedAt`, `removedAt` set on trash and cleared on restore) and `shares` (`id`, `createdAt`, `longUrl`, `shortUrl?`, `files`, `timeline`), see [§5](#5-share-slides-desktop).

`writeExtraction` rebuilds the object, so any new block must be carried explicitly (`drive`, `shares`, `courseNumber`, …). All updaters no-op when the file is absent (no backfill). Never put timeline data in it.

**`timeline.json`** (`SLIDE_TIMELINE_VERSION = 1`): an append-mostly `events` log plus a `resolutions` map. Writers: builtin recorded extraction (`video.currentTime`), Qt (media PTS, `extractor: "qt"`), and Yanhe 2.0 server slides (`'yanhe2'`). Live, Web Capture and offline extraction leave the file absent. Gaps are first-class (`unstable`, `ai_filtered`, `exclusion`, `manual_trash`). Phase-1 and 3b duplicates pass `TrashMetadata.duplicateOf` and **relink** the later event to the first-kept file. The player clock for Qt timelines is derived (`timelineOrigin` / `timelineOnPlayerClock`); never write the shifted copy back. A missing file means no timeline (no backfill from file names).

Consumers: the Lectures slides strip (`deriveCues`), the Slides preview's Metadata view (`appearancesForFile`), share links with a timeline, Make Video.

**Files on disk** (`sidecarFile.ts`): atomic replace; a damaged file is set aside as `.damaged-<ms>`, an unreadable one is never written over. Trash and crop manifests are written under `withFolderLock`; trash is write-ahead (manifest line first, then rename), and a restore never overwrites an existing file. Exports (PDF/PPTX) go to a hidden partial and are renamed over the target.

---

## 4. Share links

Canonical codec: `autoslides/src/shared/shareLink.ts` (copies in `web/` and `share/`, drift group `shareLink`).

A link is `https://share.yanhekt.org/v1#<header>.<hashes>`; both parts are base64url. Only payload version 4 is accepted; links from earlier versions are refused.

| Part | Contents |
|---|---|
| header | JSON `{ v: 4, c?, s?, l?, p, o?, e?, t? }` |
| hashes | the raw 16-byte md5 of every slide image, concatenated in slide order |

`c` / `s` / `l` are course / session / live ids ([yanhekt/api.md §4](yanhekt/api.md#4-identity)); titles are read from Yanhekt when the link is opened. `p` is the default `YYYY/M` folder; `o` maps a slide index to another folder and `e` to an extension other than `png` (both sparse). `t` = `idx:delta,idx:delta,…`: a 0-based slide index, integer seconds since the previous cue (the first delta is absolute). Reappearances reuse `idx`. The viewer rebuilds `timeline.json` via `shareTimeline`; it is **not** stored on the server. A downloaded ZIP's `timeline.json` is rebuilt the same way.

**Images.** Slide images live in the public COSS bucket `images` on `coss.yanhekt.cn`, as `images/<YYYY>/<M>/<md5 of the bytes>.<ext>`. A link names each image in full, so `shareImages` builds every URL from the payload alone and nothing asks the bucket for a listing. The share viewer and the desktop's Clone Slides from Link both read images this way; an image the bucket does not have shows as a slide that could not be loaded (viewer) or fails the clone (desktop). Images are world-readable, and the products say so.

A link costs about 22 characters per slide plus the timeline: 23 slides with a timeline make an 800-character link. Long links still work in a browser (the fragment is never sent to a server), but chat apps may break them, so the short link is the one to hand out.

**Short links** (`/v1/s/<id>`) are stored in the web Worker's KV ([web.md](web.md#slide-share-short-links)).

**Legacy Yanhekt note metadata.** Previously imported Yanhekt Editor.js notes carry a `code` block with an `autoslides` key (`slides`, `timeline`, `note`). The web editor leaves the document intact; `noteImageShare.ts` reads the optional legacy timeline and lecture ids to include them in the link it builds. Ordinary image-only shares from web Notes carry no timeline. Neither app writes these blocks.

---

## 5. Share Slides (desktop)

Slides → Select → **Share Slides** queues the selected folders (`shared/services/driveUploadQueue.ts`, one folder at a time; main `extraction/driveService.ts` sends three slides at once through `ShareService.uploadImage`), and the Slides footer shows the uploaded count. While uploads run, the toolbar button becomes **Stop Sharing**. When the queue empties, any folder with slides left behind, or a run stopped by a sign-out, is reported in one dialog (`describeShareFailures`). Uploads count as output-folder work.

- **Upload facts.** An upload's URL is `coss.yanhekt.cn/images/<YYYY>/<M>/<md5 of the bytes>.png`: public, and it cannot be deleted. So every Share Slides shows that notice first (never remembered). A record is kept only when the URL names the MD5 of the bytes sent, and a slide whose record still matches its file (size + modified time, else MD5) is never sent again.
- **Which folders.** Only `slides_*` folders directly in the output folder that have `metadata.json`; folders without it (made before 5.0.0, or by Web Capture) are not recognised and never uploaded.
- **Links.** A fully uploaded folder's current link is recorded in `shares` when the Slides page first sees it (id derived from the link), so each change to the uploaded slides or timeline leaves a new version. The folder row shows the newest, with arrows for older ones, and offers copy, shorten (stores `shortUrl`), open and remove (refused for the last link and for the current one). The row marks every version **Out of date** when none matches the folder as it is now. Records follow a re-extracted lecture to its new folder.
- **Clone Slides from Link** (`components/results/CloneSlidesModal.vue`) rebuilds a folder from any link, in a hidden `.autoslides-clone-*` folder that is then renamed. It writes `metadata.json` with `extractor: 'share'`, a `timeline.json` when the link carries one, and upload records for slides whose bytes match their URL (PNG downloads are kept byte for byte). Titles come from the app's own lookups (`ApiClient.getLectureTitles`), never from the share Worker's position label.
- **IPC.** `drive:folders`, `drive:folder`, `drive:upload`, `drive:cancel`, `drive:shortenShare`, `drive:removeShare`, `drive:recordClone` (`driveIpc.ts`); `cloudNotes:*` is the Share service bridge (`platform/shareService.ts`).

The desktop does not edit Yanhekt notes. Course Sync is the one desktop feature that writes Yanhekt notes.

---

## 6. Gotchas

### Sanitizers and the `__` delimiter

`@common/sanitizeFileName` strips `/` `\`; `downloadNaming.sanitizeDownloadName` replaces them with `_`. Both collapse `_{2,}` to `_`. Folder identity uses `__c…s…` as an unforgeable delimiter, so **append the suffix after sanitizing** and never re-sanitize a string that already has it, or `__` becomes `_` and matching breaks. The downloader and the extraction queue must use the **same** sanitizer to rebuild `.mp4` paths.

### Watch extraction vs Watch Notes

`trigger: 'watch'` folders are incomplete by nature (`isWatchExtraction`). Watch **Notes** are a separate path, gated by post-processing, and follow `watchNotesProvider` (Obsidian or Notion) on desktop, in the Yanhekt and Yanhe 2.0 players alike. The web has no Watch Notes.
