# Yanhekt requests: layers, decisions, callers

How the desktop main process asks Yanhekt (`cbiz.yanhekt.cn`) and the course
index, which source answers what, and what each feature knows when it asks.
The web app follows the same decisions with fewer layers (§5).
The endpoint contract itself (envelopes, headers, payloads) is
[api.md](api.md). Code: `autoslides/src/main/platform/yanhekt/`. Yanhe 2.0
has its own: [Yanhe 2.0 requests](../yanhe2/requests.md).

**Keep this file current:** any change to the source order or to what a
caller passes updates it in the same commit.

## 1. Layers

| Layer | File | Job |
|---|---|---|
| Transport | `platform/intranetApiTransport.ts` | Route (intranet or public), retries, connect timeouts. Host-agnostic. |
| Sender | `yanhekt/cbizClient.ts` | The only code that sends to cbiz: header set, signature, Bearer policy, which HTTP statuses are answers, the developer catalog. |
| Endpoints | `yanhekt/cbizEndpoints.ts` | One method per endpoint: path, method, Bearer rule, body, response type. Returns the envelope as sent; decides nothing. |
| Terms | `yanhekt/courseTerms.ts` | Whether a course is from an earlier term (§2, T1–T2). |
| Source order | `yanhekt/lectureSource.ts` | Courses, sessions, mic tracks, watch positions: which endpoint, in what order, what a refusal means (§2, D1–D8). |
| Front | `platform/apiClient.ts` | The one object the rest of main asks. Composes the above; keeps the one-endpoint calls (account, lives, course search, subscriptions, current term, video token). |
| Index | `platform/indexClient.ts`, `courseIndex/courseLookup.ts` | `indexClient` is the only sender to the online Index; `CourseLookup` alone decides local copy vs online (Settings → General → Search). |

`ShareService` (Share Slides upload) and `CourseCloudStore` (course notes
sync) use `CbizEndpoints` directly. The renderer never asks Yanhekt itself; it
goes through IPC to `ApiClient`.

**Enforced:** ESLint (`CBIZ_BAN` in `autoslides/eslint.config.mjs`) refuses a
cbiz URL anywhere else in main. **Exceptions:** the Developer API console
(sends what the developer typed), campus SSO (a CAS service URL; owner: do
not touch), the intranet address table and the catalog's host filter (names,
not requests).

**Not in this layer:** media. Recorded and live streams, mic `.aac` files and
COSS images are files, fetched by the video proxy and the download services
from URLs this layer handed out (signed with the video token from
`ApiClient.getVideoToken`).

## 2. Decisions

### Bearer

- **A1.** Each endpoint has one rule:
  - `bearer`: sent whenever there is a token (personal data, writes);
  - `anonymous-ok`: proved to answer without one; left out only while
    Settings → Network "prefer anonymous requests" is on;
  - `never`: the current-term tag.
- **A2.** `/v1/course/session` (session by id) is `anonymous-ok` for facts but
  `bearer` for the watch position: `user_progress` only exists for the
  account that sends the Bearer.
- **A3.** Two header sets, kept apart on purpose: `web-client` (the official
  web client's fixed headers + rolling signature) for everything, and `plain`
  (no signature) for the MinIO upload and the note calls, which have always
  been sent that way. Unify only after checking the server takes both.

### Earlier terms

Yanhekt answers `12121028` (课程已过期) for an earlier
term's course on `/v1/course`, `/v2/course/session/list`,
`/v1/course/session` and `/v1/video`, signed in or not. Only the signed-in
`/v1/course/session/list` answers, with playback URLs, mic URLs and watch
positions. The course lists (`/v1` and `/v2` `course/list` and
`course/private/list`, `/v1/course/subscription/list`) never hold an earlier
term's course, not even by its id: they answer `code: 0` without it. So its
classrooms and participant count (list-only fields) are unknown, and its
registrar number comes from the course index.

- **T1.** A course is *earlier* when this run already saw an expiry answer
  for it, or its term is before the current term. Its term: the caller's when
  given, else the course index on this computer's. The current term: the one
  saved in config while under an hour old, else `/v1/tag/semester/default`
  (falling back to the saved one).
- **T2.** Unknown term (or unknown current term) counts as *not earlier*: the
  usual order runs, and the first refusal marks the course. That costs at most
  one refused request per course per run, and nothing when the caller passes
  the term.

### Source order

- **D1.** The signed-in `/v1` session list is the primary source of a course's
  sessions in every term.
- **D2.** Only for a course not known to be earlier: an empty `/v1` list is
  checked against `/v2` (owner: kept in case `/v1` turns unreliable), and when
  both are empty, against the session ids the course index holds, each read
  by id (session detail + `/v1/video`). An earlier term's course never asks
  `/v2` or by id.
- **D3.** A `/v1` failure is thrown. A `/v2` failure keeps the empty answer
  (its expiry code marks the course). An index failure is an empty list.
- **D4.** Course facts: `/v1/course` for a course not known to be earlier,
  else the course index on this computer, else empty facts (callers keep a
  title they already have). An expiry answer marks the course.
- **D5.** A session known **only by its id** (`getSessionDownloadInfo`; used
  only by the features in §4 that start from a bare session id). The one
  place that guesses a course:
  1. the course index on this computer maps the session to its course; an
     earlier term's → that course's `/v1` list;
  2. otherwise by id: session detail, then `/v1/video`. A refusal on either →
     the `/v1` list of the course the session detail named, else the index's.

  The online Index has no session → course lookup, so without a local copy
  an earlier term's session by id is `expired`. The list needs a token; a
  by-id read does not, so `yhdl` reads credentials only when the list is read
  (`listToken`). Course facts on the list path: the session detail's when it
  answered, else the index's (the canonical title names files).
- **D5′.** A session whose **course the caller knows** (`getSessionProgress`,
  given a `CourseRef` = course id + term): an earlier term's course (T1, with
  the caller's term) → its `/v1` list; otherwise by id (with the Bearer, A2),
  and a refusal → that course's list. No index scan and no guessing; with an
  empty course id a refusal answers "no position".
- **D6.** The mic URL of a video, given its `CourseRef`:
  1. a `/v1` list row already read in this run answers it, with no request
     (every `/v1` read keeps its rows' answers, `LectureSource.listAudio`);
  2. an earlier term's course (T1, with the caller's term) reads its `/v1` list;
  3. otherwise `/v1/video`; a refusal there reads the list.

  A list row's answer, "no mic" included, stands until that list is read
  again, which replaces it. A `/v1/video` answer is not kept in main: no
  list read would ever replace it, and a new recording's mic may appear
  later. The renderer keeps every answer for its lifetime anyway
  (`getMicAudioUrl`). With an empty course id a refusal cannot be followed:
  video ids are not in the index.
- **D7.** Titles for a cloned share link come from the lists and the course
  facts only, never by id or from the online Index.
- **D8.** An empty list is an answer (no recordings, or no permission:
  Yanhekt cannot tell them apart), never an error.
- **D9.** List-only fields (classrooms, participant count) by course id
  (`lookupCourseById`, `/v2/course/list?keyword=<id>`): only for a course not
  known to be earlier (T1 with the caller's term). An earlier term's course
  asks nothing and keeps neither field; a missing participant count is shown
  as nothing, never 0.

## 3. Endpoints

| Endpoint | Bearer | Earlier term | Used by |
|---|---|---|---|
| `GET /v1/user` | bearer | — | `verifyToken` |
| `GET /v1/cas/logout` | bearer | — | `revokeToken` |
| `GET /v2/live/list` | anonymous-ok (bearer for the account's own) | — | Home, Live search, Yanhe 2.0 live twin (by registrar number) |
| `GET /v1/live` | anonymous-ok | — | live session id + registrar number (live extraction, Yanhe 2.0 live twin) |
| `GET /v2/course/list` | anonymous-ok | not listed | Search, `search`, D9 |
| `GET /v2/course/private/list` | bearer | not listed | enrolled courses, `mine` |
| `GET /v1/course/subscription/list`, `POST/DELETE /v1/course/subscription` | bearer | not listed | Pinned sync |
| `GET /v1/course` | anonymous-ok | refused | D4, course names |
| `GET /v1/course/session/list` | bearer | answers | D1, D5, D5′, D6, D7 |
| `GET /v2/course/session/list` | bearer | refused | D2 |
| `GET /v1/course/session` | anonymous-ok / bearer (A2) | refused | D2 (index rows), D5, D5′ |
| `GET /v1/video` | anonymous-ok | refused | D2, D5, D6 |
| `PUT /v1/course/session/user/progress` | bearer | — | watch progress heartbeat |
| `GET /v1/tag/semester/default` | never | — | current term (T1) |
| `GET /v1/auth/video/token` | anonymous-ok | — | CDN signing |
| `POST /v1/minio/upload` | bearer, plain | — | Share Slides |
| `/v1/note…`, `/v1/note/group…` | bearer, plain | — | course notes sync |

## 4. Callers: what they know and what they pass

**Rule for callers: pass every fact you already hold.** A course is passed
as a `CourseRef` (`@common/apiTypes`: course id + term key), a term from a
row, pin or snapshot through `courseTermKey(…)` (`@common/searchSources`),
which reads `school_year` + `semester` and answers null when either is
missing. With the term, T1 needs neither the course index nor a refused
request. The guessing in D5 is only for the features that start from a bare
session id; anything that knows the course must not call
`getSessionDownloadInfo`.

**API (main `ApiClient`, renderer `ApiClient`, IPC arguments positional and
primitive):**

| Call | Takes |
|---|---|
| `getSessionDownloadInfo(sessionId, token, listToken?)` | a bare session id (D5) |
| `getSessionProgress(sessionId, token, course)` / renderer `getResumePosition(sessionId, token, course, duration?)` | `CourseRef` (D5′) |
| `getVideoAssets(videoId, token, course)` / renderer `getMicAudioUrl(videoId, token, course)` | `CourseRef` (D6) |
| `getCourseInfo(courseId, token, term?)`, `getCourseSessions(…, term?)`, `getCourseDetail*(…, term?)` | the term when known |

Starting from **a session id only** (the guessing is the point here):

| Feature | Knows | Calls | Path |
|---|---|---|---|
| Search page Open by ID, `autoslides://session/<id>` (`openById.ts`) | session id | `getSessionDownloadInfo`, then `getCourseInfo` and `lookupCourseById` with the answer's term | D5, D9 |
| Download panel session-id box (`useSessionIdDownload.ts`) | session id | `getSessionDownloadInfo` | D5 |
| CLI `session <id>`, `download <id>` (`downloadPlan.resolveLecture`, `commands/session.ts`) | session id | `getSessionDownloadInfo` (+ `listToken`) | D5 |

Starting from **a course**:

| Feature | Knows | Passes |
|---|---|---|
| Course page (`useSessionPage` → `getCourseInfo`, `lookupCourseById`) | the course it was opened with (row, pin, search card) | course id + its term when it has one (to both); else the term is read from the detail inside |
| Course page mic buttons (`getMicAudioUrl`) | video id; the page's course | `CourseRef` from the merged course details (`courseRefOf`) |
| Player (`PlaybackPage` → `useVideoPlayer`: mic, watch position) | session row; `props.course` | `CourseRef` (course id + `courseTermKey(props.course)`) |
| Download queue, audio rows (`downloadService`) | session snapshot with its course | `CourseRef` (`item.courseId` + the snapshot's term) |
| Lectures player (`useLocalLecturePlayer`: mic, watch position) | library course | `CourseRef` (course id + the library's `schoolYear` / `semester` when known) |
| Home "My Courses" row thumbnails (`useHomeThumbnails` → `getCourseInfo`) | the row, from `/v2/course/private/list` (current term) | course id + term |
| Lectures course metadata (`lectureCourseMetaCache` → `getCourseInfo`, then `lookupCourseById`) | course id from the folder name | course id (no term to give); the lookup gets the detail's term |
| CLI `course <id>`, `download --course` | course id; then the detail (or the index) | the detail's term to `getCourseSessions` |
| CLI mic of a `--course` row or by-id lecture (`resolveStreamUrl`) | the lecture | the row's `audio_url` / the lookup's `audioUrl`; else `CourseRef` |
| Yanhe 2.0 twin (`yanhe2TwinResolver`) | the Yanhekt course found for the aita course | its term (else aita's) to `getCourseSessions` |
| Yanhe 2.0 live twin (`findLive`) | the aita course's number, the class's start | the number to `searchLiveList`, then the broadcast id to `readLiveDetail`; never the session list, which lacks a class in progress |
| Pinned / enrolled title fill (`getCourseDetailOrIndex`) | the pin / cloud entry | course id + its term when it has one |
| Share link titles (`getLectureTitles`) | course id, session id from the link | both (no term in a link) |
| Search page index cards (`CourseLookup` → `getCourseDetail`) | index row | course id + the row's term |
| Search page index card fill, renderer (`fillIndexCourses` → `api:getCourseDetail`) | index row of the current term (earlier terms are not filled) | course id (the term is the current one; passing it would only skip a lookup in the local index) |

Callers with no term to give (share links, Lectures metadata from a folder
name) rely on T2: the course index, else assume current and let the first
refusal mark the course.

## 5. The web app

The web (`web/`) keeps the same decisions; where they differ is below.

**Layers.** No split is needed: `web/frontend/src/lib/api.ts` is the one
sender in the browser (`request` / `requestMethod`; `notes/notesClient.ts`
sends through it) and holds the source order. The Bearer rule (A1) lives in
the Worker, `web/src/lib/yanhektEndpoints.ts`: the `/api/yanhekt` allowlist
with `forward` / `omit` / `omit-unless-personal` per endpoint. Its test fails
when `api.ts` or `notesClient.ts` names a path the table lacks, which does
the job of the desktop's `CBIZ_BAN`. Every web request is a billed Worker
request, so a request saved matters more than on the desktop.

**Differences:**

- **No local course index.** T1 has only the caller's term and the
  expiry answers seen on this page; an unknown term costs one refused
  request (T2). So callers must pass the term: `courseTermKey(course)` from
  `lib/api.ts` (same rule as the desktop's).
- **Session lists: `/v1` only** (owner), no `/v2` check (D2). An empty list
  for a course not known to be earlier still falls back to the Index's
  session ids (the Worker's `/api/index/*`), each read by id.
- **A session by id needs its course from the caller** (`getSessionById(id,
  token, knownCourseId?, term?)`, a player link carries both). Without a
  course id an earlier term's session is `expired`: there is no session →
  course lookup on the web (D5 step 1 does not exist).
- **Mic (D6):** `getMicAudioUrl(videoId, token, course)`; every `/v1` list
  read (`getCourseInfo`) puts its rows' answers, "no mic" included, in the
  page's mic memo, which also keeps `/v1/video` answers for the page's
  lifetime (no separate main-process memo).
- **Watch position (D5′):** `getResumePosition(sessionId, token, course,
  duration?)` reads the list row past the list's 5-minute memo (a memo would
  resurrect a stale playhead), and the write is the `/hls/` segment piggyback or the
  edge `PUT`, never a wall-clock heartbeat.
- **Current term:** `getAvailableSemesters` stores it in localStorage
  (`autoslides.currentTerm`) and uses it without a request while under an
  hour old.

| Feature | Passes |
|---|---|
| Course page (`useSessionPage` → `getCourseInfo`, `lookupCourseById`) | course id + `courseTermKey(course)` |
| Playback page session list (`PlaybackPage` → `getCourseInfo`) | course id + term |
| Player cold link (`PlayerRoute` → `getCourseDetailIfAvailable`, `getSessionById`, `lookupCourseById`) | the link's course id + term |
| Slide metadata registrar number (`useSlideExtraction` → `courseNumberOf`) | course id + term: an earlier term's course is read from the Index by id; otherwise the list, and the Index when the list does not give it |
| Player mic and resume (`useVideoPlayer` → `getMicAudioUrl`, `useWatchProgress` → `getResumePosition`) | `CourseRef` (course id + `courseTermKey(course)`) |
| Yanhe 2.0 twin (`courseTwins` → `getCourseDetailIfAvailable`; number from the Index by id, then the list only for a course not known to be earlier) | course id + the row's term |

## 6. Watch progress

The read is `user_progress` on the session ([api.md §5](api.md#5-catalog-course-session-live));
the write is `PUT /v1/course/session/user/progress`. Parsing (`[]` vs object,
the decimal strings, the resume rule) is pure and lives in
`@common/watchProgress` (byte-identical cases file in web): a position under
10 s, or within 15 s of the end of the recording (`videos[].duration`), starts
at 0. The apps read `progress_current` only; `progress_overall` is the furthest
point reached, not the length. The read is never memoised (desktop
`getSessionProgress` is in `UNCACHED_METHODS`; web gives `/v1/course/session`
its own zero-TTL entry), and the heartbeat `PUT` is not treated as a write by
the request cache. Any failure starts at 0 without a banner.

The desktop sends the `PUT` from `renderer/shared/services/watchProgressService.ts`, shared by the playback page and the Lectures player: a **wall-clock** 5 s interval reporting `floor(currentTime / 5) * 5` whenever that bucket changes and the video is playing, plus one final report on teardown. Wall-clock rather than `timeupdate` because a watch tab may run at 16x, where media time would fire several PUTs a second. Both surfaces are user-controlled (`resumeFromServerProgress` / `resumeFromServerProgressLectures`, **default on** — the position is the user's own, on the platform they are signed in to, and the official player behaves the same way); **task-queue tabs never resume or report** — a batch extraction must cover the lecture from 0.

**Web sends it from its own recorded-media routes instead.** A 5 s interval would cost ~1000 Worker requests per 90-minute lecture — four times what streaming it costs — so the heartbeat rides a request the browser is already making. An hls.js `fLoader`, while playing, appends `&sid=<session id>&p=<floor(t/5)*5>` to the `/hls/` segment URLs it fetches and sends the viewer's login token as `Authorization: Bearer` on those requests only (not on playlist, prefetch or paused fetches). The Worker then PUTs it inside `ctx.waitUntil` — a **subrequest**, which Cloudflare does not bill as a request. The Worker cannot derive the position itself: hls.js fetches up to a full 30 s buffer ahead, so a segment's own media offset would resume the lecture roughly a minute late. The only billed reports are at the edges: **on pause** (the play→pause edge, spotted in a purely local 5 s tick so it covers every way a video can stop, in single and dual mode) and **on close** (`stop()` plus a `pagehide` handler). There is deliberately no wall-clock fallback for sessions that cannot piggyback — native HLS — because that would reintroduce exactly the per-lecture-minute cost the design exists to avoid; those viewers still resume correctly and lose only granularity if the tab is killed mid-play. Native HLS is narrower than "Safari": `Hls.isSupported()` is true wherever `ManagedMediaSource`, `MediaSource` or `WebKitMediaSource` exists, so desktop Safari, iPadOS and iOS 17.1+ all piggyback — it is iPhones before 17.1 and MSE-disabled browsers that do not. Dual streams report from the **master** instance only. This is the one place the recorded-media routes forward the login token to Yanhekt, as the Bearer the progress API requires, and it only happens when `sid`, `p` and the Bearer are all present.

## 7. Who calls what, across packages

| Call | Desktop | Web SPA | `web/` Worker | `share/` |
|---|---|---|---|---|
| Course list / detail / tags | `ApiClient` | `/api/yanhekt/…` | proxy; Bearer stripped | anonymous `fetchCourse` |
| Session list | `getCourseInfo` (auth) | same | proxy; Bearer kept | — |
| Session by id | `getSessionDownloadInfo` (download-by-id; anonymous-ok) + `getSessionProgress` (auth, `user_progress`) | `getResumePosition` reads `user_progress` | allowlisted; **Bearer kept** (it carries `user_progress`) | `fetchSession` |
| Watch progress PUT | `reportSessionProgress` (watch + Lectures; setting, default on) | tail + native-HLS only; the rest rides the `/hls/` segments | exact-match `PUT` allowlist; piggybacked on `/hls/<path>?sid=&p=` with the token as Bearer | — |
| Public live / search | anonymous-ok | proxy; stripped | stripped | — |
| Personal live / private courses / subscribe | auth | proxy; kept | kept | — |
| `/v1/user` | `verifyToken` | proxy | kept | — |
| Logout | `revokeToken` | proxy | kept | — |
| Notes | course notes sync only (`CourseCloudStore`) | `/api/yanhekt/v1/note*` | kept | — |
| MinIO upload | `shareService` | `/api/yanhekt/v1/minio/upload` | kept | — |
| Video token | `getVideoToken` (anonymous-ok) | — | anonymous mint `id=0` for `/hls/*` (web Worker mints it; not allowlisted for the SPA) | — |
| Sign VOD | main-process proxy | — | `/hls/<cvideo path>` | — |
| Live HLS | optional intranet map | **direct CDN** | — | — |
| COSS image get (no listing) | `shareService` | browser, direct | — | viewer, direct |
| CAS | `campusSso/` | `/api/login` | `campusSso.ts` | — |

The web Worker also reads course and session details anonymously for the Index site's course page (`/api/index/courses/{id}/yanhekt…`, [web.md](../web.md#index-api)).
