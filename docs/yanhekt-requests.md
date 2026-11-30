# Yanhekt requests on the desktop: layers, decisions, callers

How the desktop main process asks Yanhekt (`cbiz.yanhekt.cn`) and the course
index, which source answers what, and what each feature knows when it asks.
The endpoint contract itself (envelopes, headers, payloads) is
[architecture.md §9](architecture.md#9-yanhekt-api). Code:
`autoslides/src/main/platform/yanhekt/`. Yanhe 2.0 has its own: [yanhe2-requests.md](yanhe2-requests.md).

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

Since 2026-11-02 Yanhekt answers `12121028` (课程已过期) for an earlier
term's course on `/v1/course`, `/v2/course/session/list`,
`/v1/course/session` and `/v1/video`, signed in or not. Only the signed-in
`/v1/course/session/list` answers, with playback URLs, mic URLs and watch
positions.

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

## 3. Endpoints

| Endpoint | Bearer | Earlier term | Used by |
|---|---|---|---|
| `GET /v1/user` | bearer | — | `verifyToken` |
| `GET /v1/cas/logout` | bearer | — | `revokeToken` |
| `GET /v2/live/list` | anonymous-ok (bearer for the account's own) | — | Home, Live search |
| `GET /v1/live` | anonymous-ok | — | live session id + registrar number |
| `GET /v2/course/list` | anonymous-ok | — (current term only) | Search, `search` |
| `GET /v2/course/private/list` | bearer | — | enrolled courses, `mine` |
| `GET /v1/course/subscription/list`, `POST/DELETE /v1/course/subscription` | bearer | — | Pinned sync |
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
| Search page Open by ID, `autoslides://session/<id>` (`openById.ts`) | session id | `getSessionDownloadInfo`, then `getCourseInfo(…, term of the answer)` | D5 |
| Download panel session-id box (`useSessionIdDownload.ts`) | session id | `getSessionDownloadInfo` | D5 |
| CLI `session <id>`, `download <id>` (`downloadPlan.resolveLecture`, `commands/session.ts`) | session id | `getSessionDownloadInfo` (+ `listToken`) | D5 |

Starting from **a course**:

| Feature | Knows | Passes |
|---|---|---|
| Course page (`useSessionPage` → `getCourseInfo`) | the course it was opened with (row, pin, search card) | course id + its term when it has one; else the term is read from the detail inside |
| Course page mic buttons (`getMicAudioUrl`) | video id; the page's course | `CourseRef` from the merged course details (`courseRefOf`) |
| Player (`PlaybackPage` → `useVideoPlayer`: mic, watch position) | session row; `props.course` | `CourseRef` (course id + `courseTermKey(props.course)`) |
| Download queue, audio rows (`downloadService`) | session snapshot with its course | `CourseRef` (`item.courseId` + the snapshot's term) |
| Lectures player (`useLocalLecturePlayer`: mic, watch position) | library course | `CourseRef` (course id + the library's `schoolYear` / `semester` when known) |
| Home "My Courses" row thumbnails (`useHomeThumbnails` → `getCourseInfo`) | the row, from `/v2/course/private/list` (current term) | course id + term |
| Lectures course metadata (`lectureCourseMetaCache` → `getCourseInfo`) | course id from the folder name | course id (no term to give) |
| CLI `course <id>`, `download --course` | course id; then the detail (or the index) | the detail's term to `getCourseSessions` |
| CLI mic of a `--course` row or by-id lecture (`resolveStreamUrl`) | the lecture | the row's `audio_url` / the lookup's `audioUrl`; else `CourseRef` |
| Yanhe 2.0 twin (`yanhe2TwinResolver`) | the Yanhekt course found for the aita course | its term (else aita's) to `getCourseSessions` |
| Pinned / enrolled title fill (`getCourseDetailOrIndex`) | the pin / cloud entry | course id + its term when it has one |
| Share link titles (`getLectureTitles`) | course id, session id from the link | both (no term in a link) |
| Search page index cards (`CourseLookup` → `getCourseDetail`) | index row | course id + the row's term |
| Search page index card fill, renderer (`fillIndexCourses` → `api:getCourseDetail`) | index row of the current term (earlier terms are not filled) | course id (the term is the current one; passing it would only skip a lookup in the local index) |

Callers with no term to give (share links, Lectures metadata from a folder
name) rely on T2: the course index, else assume current and let the first
refusal mark the course.
