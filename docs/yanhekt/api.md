# Yanhekt API (`cbiz.yanhekt.cn`)

Yanhekt (`yanhekt.cn`) is the campus lecture platform every package talks to. This document is the contract: hosts, headers, which calls need a login token, and the JSON shapes we actually read. Examples below use a fictional course **70101** / session **850101** (泛函分析, Functional Analysis, 2025–2026 第一学期) unless noted. Course titles, teacher names, ids, rooms and recording paths in the examples are made up; field names, shapes and codes are as observed. Personal fields (`badge`, `nickname`, `phone`, note titles, enrolled-only lists) are redacted.

It covers `www.yanhekt.cn` / `cbiz.yanhekt.cn` only, and only what AutoSlides calls. Related:

- [requests.md](requests.md): how the desktop and web apps choose among these endpoints (layers, Bearer rules, earlier terms, source order, callers, watch progress).
- [www-endpoints.md](www-endpoints.md): the rest of what the official web app calls (about 50 more cbiz paths, its AI assistant API and its telemetry), read from its front-end bundle and not live-tested.
- [Yanhe 2.0 API](../yanhe2/api.md): `aita.yanhekt.cn`, a separate API with its own ids, sign-in, envelopes and media signing, including how its courses and sessions map onto the cbiz ids below.

Unless noted otherwise, write request bodies come from our clients and were not live-tested.

## Contents

1. [Hosts and envelope](#1-hosts-and-envelope)
2. [Headers and signatures](#2-headers-and-signatures)
3. [Auth vs anonymous](#3-auth-vs-anonymous)
4. [Identity](#4-identity)
5. [Catalog, course, session, live](#5-catalog-course-session-live)
6. [Recorded VOD and the CDN](#6-recorded-vod-and-the-cdn)
7. [Account, notes, MinIO, logout](#7-account-notes-minio-logout)
8. [Campus CAS](#8-campus-cas)

## 1. Hosts and envelope

| Host | Role |
|---|---|
| `cbiz.yanhekt.cn` | Business REST (`/v1`, `/v2`) |
| `cvideo.yanhekt.cn` | Recorded HLS (`.m3u8` / `.ts`) |
| `clive8.yanhekt.cn` … `clive15.yanhekt.cn` | Live HLS (unsigned, CORS-open) |
| `coss.yanhekt.cn` | Public MinIO/COS (`/images/…`). On campus it resolves to the cbiz addresses; the desktop routes its image downloads over the intranet like the API |
| `www.yanhekt.cn` | Official SPA. **Spoof this Origin** on server-side cbiz calls |
| `sso.bit.edu.cn` | Campus CAS (login only; not Yanhekt) |
| `aita.yanhekt.cn` | Yanhe 2.0: a separate API, sign-in and `/play/` signing scheme. See [Yanhe 2.0 API](../yanhe2/api.md) |

Almost every cbiz response is:

```json
{ "code": 0, "message": "", "data": {} }
```

`code` is a number **or** a numeric string (`0` / `"0"`). Success is `code === 0 || String(code) === "0"`. HTTP status is **200 even on auth failure** — do not key off status. Strict-auth failures may also set `displayable` and `module` (e.g. `/v1/user` after logout: `"displayable": true, "module": "user_regular_runtime", "data": []`). `displayable: false` means `message` is not meant for end users. The desktop maps failed envelopes in one place, `autoslides/src/main/platform/cbizEnvelope.ts`: it words `13001001` and `99151011` itself, and any other code shows as `API error: <message> (code: <code>)`.

| `code` | Meaning (observed / handled) |
|---|---|
| `0` | OK. Some gated GETs still return this with `data: []` (see [§3](#3-auth-vs-anonymous)) |
| `61101113` | `用户未登录` — no/invalid Bearer on a strict-auth endpoint |
| `61101114` | `系统繁忙` — observed from a **non-existent** route, e.g. any `/v3/*` twin of these endpoints. Treat as "route does not exist" |
| `12131112` | `service runtime exception` — `/v1/live/list?user_relationship_type=1` with no/invalid Bearer (the v2 twin is silent-empty instead) |
| `12131113` | `/v1/live/list?status=0` (ended filter) — rejected; the public lists hold no ended rows anyway ([§5.1](#51-v1-twins-of-the-v2-endpoints)) |
| `12111010` | Course not found (`GET /v1/course`) |
| `13001001` | Auth failed (desktop error map) |
| `99151011` | `failed to invoke service` — Yanhekt's gateway could not reach the backend (`displayable: false`, `module: "frame_client_request"`, `data: []`). Transient, not tied to one route; seen on `/v2/course/private/list`. Shown as "Remote server error or is temporarily down, please try again later" |

`data` is **not** always an object:

- Laravel paginator: `{ current_page, data: [...], last_page, per_page, total, … }` (`/v2/course/list`, public `/v2/live/list`, `/v1/note/list`, …).
- Bare array: authenticated session list (`/v1/course/session/list`, [§5.1](#51-v1-twins-of-the-v2-endpoints)), `/v1/note/group/list`, `/v1/tag/list`.
- Single tag row: `/v1/tag/semester/default`.
- Silent empty array **and** `code: 0`: unauth session list, unauth personal live, unauth private course list.
- Single object: `/v1/course`, `/v1/course/session`, `/v1/video`, `/v1/user`, `/v1/auth/video/token`.

Ids arrive as **JSON numbers**. Normalise with `String(...)` at router / `Map` / share-payload boundaries.

## 2. Headers and signatures

Server-side callers (Electron main, `web/` Worker, `share/`) send:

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

**Browser on `www.yanhekt.org` cannot call cbiz.** A foreign Origin is HTTP **403** at the edge (not merely missing CORS). `web/src/routes/yanhektProxy.ts` spoofs the official Origin. The SPA must still send `Authorization: Bearer <32-hex>` on every `/api/yanhekt/*` request (malformed → 403 **before** upstream) so the Worker is not an open proxy; the Worker then **strips** Bearer on anonymous-ok GETs.

Notes (`/v1/note*`) and MinIO only require `Authorization` + `Xdomain-Client: web_user` + official Origin; desktop `ShareService` does not send `Xclient-*` for MinIO.

CDN signing is a **different** scheme — [§6](#6-recorded-vod-and-the-cdn). CDN requests never send the user Bearer.

## 3. Auth vs anonymous

A 32-hex **login token** comes from campus CAS ([§8](#8-campus-cas)). It is not a JWT we parse.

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
| `GET /v2/course/session/list?course_id=` | `code: 0`, `data: []` | Only the desktop app's fallback for an empty `/v1` list — see [v1 twins](#51-v1-twins-of-the-v2-endpoints) |
| `GET /v2/live/list?user_relationship_type=1` | `code: 0`, `data: []` (bare array) | Paginated personal lives. `/v1` twin: unauth is `12131112`, not silent-empty |
| `GET /v2/course/private/list?…` | `code: 0`, `data: []` (bare array) | Paginated enrolled courses (v2 returns a **subset**). `/v1` twin is richer and complete, but unauth is strict `61101113`, not silent-empty |
| `GET /v1/user` | `61101113` | Profile |
| `GET /v1/course/subscription/list` | `61101113` | Paginated subscriptions |
| `GET /v1/note/list`, `GET /v1/note`, `GET /v1/note/group/list` | `61101113` | Account notes |
| `GET /v1/cas/logout` | n/a | Best-effort revoke |
| `PUT /v1/course/session/user/progress` | (not probed unauth) | Official SPA heartbeat. Desktop sends it while a *watched* recording plays (`reportSessionProgress`), gated on the resume settings |
| `POST/PUT/DELETE` notes, subscribe, MinIO | Auth required (from our clients) | — |

**Desktop** (`preferAnonymousApiRequests`, default **false**): when the flag is on **and** the method opted in, omit `Authorization`. Opted-in: course list, `/v1/course` first hop, public live list, live search, video token. Always unauth: `getAvailableSemesters`. Never anonymous: session **list**, personal lists, subscriptions, `/v1/user`, logout, image upload.

**Web Worker** strips Bearer upstream for: `GET /v1/tag/semester/default`, `GET /v2/course/list`, exact `GET /v1/course`, exact `GET /v1/live`, `GET /v1/course/session`, `GET /v2/live/list` when `user_relationship_type !== "1"`. Prefix matching on GET would otherwise treat `/v1/course/subscription/list` as anonymous — the omit list uses **exact** `/v1/course` so subscription stays authenticated.

**Share** never sends a user Bearer. **Relay** never sends one; it mints the anonymous video token.

Auth protects **discovery** (enumerate sessions of a course, personal catalogs, notes) and account APIs. It does **not** protect VOD once `session_id` or `video_id` is known ([§6](#6-recorded-vod-and-the-cdn)).

## 4. Identity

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

Share payload v4 stores `c` / `s` / `l` (course / session / live). `c` is denormalised convenience for recorded links; Index D1 is ids-only and hydrates titles from Yanhekt at read time.

## 5. Catalog, course, session, live

Used by desktop `ApiClient` and web `/api/yanhekt/*`. Query `semesters[]` is repeated for each tag id (empty = all terms). `keyword` on course list accepts a name **or** a numeric course id (`keyword=70101` returns one row).

### `GET /v2/course/list`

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

### `GET /v1/course?id=70101&with_professor_badges=true`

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

### `GET /v2/course/session/list?course_id=70101`

**Auth required** (`data: []` if not). Bare array (not a paginator). This is how desktop/web hydrate playback: `videos[].main` / `videos[].vga` are the unsigned VOD URLs we later sign.

> **The apps read the `/v1` twin** (`GET /v1/course/session/list?course_id=`): same bare-array shape, richer rows (`user_progress`, mic `audio`), and it answers for earlier terms. `/v2` has been seen answering `data: []` for courses that have sessions. See [§5.1](#51-v1-twins-of-the-v2-endpoints). The desktop app also asks `/v2` when `/v1` is empty for a course that is not from an earlier term. When the lists are empty, the desktop app and the web app fall back to the Index's session ids (the desktop from its course index, the web app through `/api/index/courses/{id}/sessions`, [index-api.md](../index-api.md)) and read each session by id.
>
> **Earlier terms:** for a course of a term before the current one, `/v1/course`, `/v2/course/session/list`, `/v1/course/session` and `/v1/video` all answer `12121028` 课程已过期, signed in or not. Only the signed-in `/v1` list answers: its rows carry the playback URLs, the mic URL (`audio`) and `user_progress`. How the apps decide that a course is from an earlier term: [requests.md §2](requests.md#earlier-terms). The shape below is common to both versions.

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

`day` is a string here, a number on session-by-id. The block above is the subset common to both versions; for the **full v1-twin row** (which adds `user_progress`, `parent_id`, `section_group`, `weight`, and audio sidecar fields on `videos[]`) and the v2-only keys (`is_live`, `is_record`, `section_big_*`, `week_type`) see [§5.1](#51-v1-twins-of-the-v2-endpoints).

### `GET /v1/course/session?session_id=850101&with_video=true`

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

Because the field only exists for the account holding the Bearer, a read for `user_progress` is never anonymous ([requests.md](requests.md) A2). How the apps read and write it: [requests.md §6](requests.md#6-watch-progress).

### `PUT /v1/course/session/user/progress`

Official SPA, while a recorded session is playing. **Auth required.** Used by both AutoSlides clients ([requests.md §6](requests.md#6-watch-progress)); allowlisted as an exact-match `PUT` on the web Worker.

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

### `GET /v2/live/list`

`page`, `page_size` (desktop default 16), optional `keyword`, optional `user_relationship_type` (`0` / omitted = public catalog, **anonymous-ok**; `1` = personal, **auth**, unauth → empty array).

`keyword` matches broadcast titles, and also the course's registrar `number`, although rows do not carry it: a number answers with that course's current and coming broadcasts. `GET /v1/live?id=` confirms the number.

Public catalog is a paginator (thousands of rows). A row:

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

Our `LiveStream.status` comment is `0=ended, 1=live, 2=upcoming`. Sampled live-list rows used `1` (same-day) and `2` (later days); a **finished** session’s nested `live.status` was `3`. Prefer schedule timestamps. Cover: use `img`, not `course.image_url` (often `""`). Course id: use `session.course_id` (or `source_id`), not `course.id`.

### `GET /v1/live?id=760202&with_session=true&with_course=true`

Broadcast detail **by id**, anonymous-ok. Example: live `760202` / course `68001`.

**Both `with_*` flags are required.** Omitting either answers `61101114 系统繁忙` with `data: []` — a hard error, not a partial payload. Unknown id → `12131011 直播不存在`; missing `id` → `61101210`.

This is the only way to resolve a broadcast id without paging the live list, and it is what `web/` uses for a cold deep link to `/player/live/:id` (`PlayerRoute.hydrateLive`).

**It is also the live → session lookup.** `session.id` here is the session behind the broadcast, and the session exists before the class starts (its `video_ids` stay `[]` until the recording attaches). Live extraction names its folder `__c<course>s<session>l<live>` from it: the session id makes the folder findable by session, the live id keeps it apart from the recorded extraction of the same session (the titles are identical, and extraction appends into an existing folder). One lookup per broadcast, cached for the renderer's life (desktop `features/course/liveSessionIds.ts` → `ApiClient.getLiveDetail`, web `composables/liveSessionIds.ts` → `getLiveById`), awaited for up to 5s when extraction builds the name; a failure or timeout falls back to `__c<course>l<live>`. The Lectures slides strip prefers the folder without `l` when both match a session, since live folders have no `timeline.json`. Deliberately not used: the `/v1/live/list` twin's `session_id` ([§5.1](#51-v1-twins-of-the-v2-endpoints)).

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

### `GET /v1/tag/semester/default`

The only upstream source of the current term. `/v1/tag/list?with_sub=true` has no `semesters` row (only `degrees`, `colleges`, `attributes`), so Yanhekt offers no term list. This one anonymous call returns the current term's row: `{ id: 110, parent_id: 4, name: "2026-2027 第一学期", param: "semesters", sort: 17, … }`. `parseSemesterName` turns `2025-2026 第一学期` into `{ schoolYear: 2025, semester: 1, labelEn: "2025 Fall" }`. `getAvailableSemesters` (desktop main and `web/frontend/src/lib/api.ts`) returns it; the desktop Search page lists earlier terms back from it (`termOptionsBackFrom`). No hardcoded fallback: a failure throws.

`/v2/course/list` **ignores** `semesters[]` (every filter answers the same current-term courses), so Yanhekt's own course search covers the current term only. No course list returns an earlier term's course, not even with its id as the keyword: `/v1` and `/v2` `course/list`, `/v1` and `/v2` `course/private/list`, and `/v1/course/subscription/list` all answer `code: 0` without it. So an earlier term's course has no classrooms or participant count anywhere (only list rows carry them). Earlier terms are searched in the course index (the desktop's local copy or the online Index, [share.md](../share.md)).

### Personal course lists (auth)

- `GET /v2/course/private/list?page=&page_size=&user_relationship_type=1&with_introduction=true` — enrolled courses. Unauth: empty array. Shape of a row matches course list (string professors, `classrooms[]`).
- `GET /v1/course/subscription/list?page=&page_size=` — **strict** auth (`61101113`). Default upstream `page_size` is **4** if omitted; always pass an explicit size. Rows are richer (`professor_names`, object `professors`, `college`, `professor_badges`, …). Desktop pins vs web subscriptions: [product names](../overview.md#product-names-are-per-surface-owner-rulings).
- `POST /v1/course/subscription` body `{ "course_id": "<id>" }`; `DELETE` same URL + same JSON body. `Content-Type: application/json` is required on DELETE-with-body. Success `{ code: 0 }`. (Not live-tested.)

### 5.1 v1 twins of the v2 endpoints

**Every cbiz `/v2` endpoint the official SPA calls also answers under `/v1`, and the `/v1` twin is equal-or-better on all five.** There is no `/v3` twin — those answer `61101114 系统繁忙` (route does not exist). The SPA itself calls only the `/v2` form; the `/v1` twins are undocumented upstream but live. The table compares them with a token, without one and with a bogus one.

`/v2/course/session/list` has been seen answering `code: 0, data: []` **even with a valid token** for courses that have sessions. **Session lists use the `/v1` twin; the other endpoints are safe to switch too but watch the unauth failure mode (below).**

| Endpoint | `/v1` vs `/v2` | Unauth (`/v1` → `/v2`) |
|---|---|---|
| `course/session/list?course_id=` | **The apps use v1 first** (v2 has been seen empty). v1 rows carry `user_progress`, `parent_id`, `section_group`/`section_group_title`, `weight`, and `videos[]` with `audio`/`audio_origin` + `session_id`. v2 rows have `is_live`/`is_record`/`section_big_*`/`week_type` but **no `user_progress` and no audio sidecar** | both silent-empty; a real token is required, bogus does not unlock |
| `course/private/list` (enrolled) | v2 returns a **subset** of enrolled courses with fewer fields; v1 returns **all**, with `college`, `session_count`, `professor_names`, `introduction`, … | **v1 strict `61101113`** → v2 silent-empty |
| `course/list` (catalog) | v1 is a **superset**: more rows, same ids where they overlap, plus 12 fields per row v2 drops (`college`/`college_id`, `session_count`, `session_ongoing`, `type`/`type_name`, `video_status`, `visibility`, `professor_names`, `professor_badges`, `is_record_room`, `lx_state`). v2 has no field v1 lacks | both anonymous |
| `live/list` | **different list**: v1 rows carry `session_id` (v2 drops it); v2 adds `started_at`/`ended_at`/`code_required`. Different order (v1 ascending id, v2 descending) and totals | public: both anonymous. `user_relationship_type=1`: **v1 `12131112`** → v2 silent-empty |
| `course/graph/list` (college-grouped catalog; **unused by us**) | college-bucketed `{ college, list[] }`; v1 returns one more college group than v2 | both anonymous |

**What we do:** session lists use the `/v1` twin; the other endpoints still use `/v2`. The order of fallbacks (`/v2`, then the Index's session ids) is in [requests.md](requests.md) D1–D3.

**The trap when switching:** the `/v1` twins of the *personal* lists fail **loudly** (`61101113` / `12131112`) where the `/v2` forms fail **silently** (`code: 0, data: []`). Code that moves to a `/v1` twin must treat those codes as "not logged in / retry auth", not as "no results".

#### Response structures (v1 twins)

Ids and personal fields below are fictional / redacted; field **names and types** are as observed. Each twin returns the same `{ code, message, data }` envelope; only `data` is shown.

**`GET /v1/course/session/list?course_id=70101`** — bare array, **auth required** (silent `[]` otherwise). The v2 twin is the same shape minus the v1-only keys. Full row (compare the trimmed common subset in [§5](#5-catalog-course-session-live)):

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

- **v1-only** vs the v2 twin: `parent_id`, `section_group`, `section_group_title`, `weight`, `user_progress`, and on each `videos[]` entry `session_id`, `room`/`room_origin`, **`audio`/`audio_origin`** (the classroom mic sidecar, [§6](#6-recorded-vod-and-the-cdn)). **v2-only**: `is_live`, `is_record`, `section_big_start`/`section_big_end`, `week_type`.
- `user_progress` is the same per-account watch-history object as on session-by-id ([§5](#5-catalog-course-session-live)): an **object** after this account has played the session, `[]` otherwise. The decimal-string seconds parse through `@common/watchProgress`. So the v1 list hop carries resume state the v2 list never did. It is also the **resume fallback for expired courses**: session-by-id refuses them with `12121028`, so desktop `getSessionProgress` and web `getResumePosition` take the course id and read this row instead (web reads it uncached, past the list's 5-minute memo).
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
- Because the v1 row already has `session.course_id` and a rich `course`, the per-course title lookup `/v1/course?id=` ([§5](#5-catalog-course-session-live)) is unnecessary when paging the v1 live list — though we still call v2 for the public list, so that lookup stays.
- `status`: same `0=ended, 1=live, 2=upcoming` as the v2 row; prefer the schedule timestamps.

**What samples of the public lists showed** (anonymous, at night and during evening classes):

- **`session_id` is correct.** For rows sampled across the list, `GET /v1/course/session?session_id=<session_id>&with_video=true` matched the live row on course id (`session.course_id` = `course.id` = `source_id` = session `course_id`), course title, `section_group_title`, `location`, schedule start/end, and the session's nested `live.id` pointed back to the live id. It is the only way to learn a live's session id **before** the class: `/v2` rows carry none.
- **Both public lists hold only current and upcoming rows.** At night every row was `status: 2`, scheduled from that day to about 10 days out; during class hours the running ones are there with `status: 1`. Ended lectures are not listed. `status=1` on `/v1` filters to the running ones (empty at night); **`status=0` filter on `/v1` → `12131113`** (rejected).
- **v1 lists fewer rows than v2** (about 6% fewer). Every v1 id is in v2; the v2-only rows look the same (`visibility: 3`, `type: 0`, `source_type: 1`), so the reason is unknown. For a v2-only row, `GET /v1/live?id=` still returns `session_id` and `session.id`. **Switching the list wholesale to v1 drops lectures;** keep v2 for the list and resolve the session id from v1 (match by live id, or the per-id detail).
- An upcoming session already exists by id, with `video_ids: []`. The recording attaches after the class (the sample video's `created_at` is about a minute after `ended_at`), so re-read the session later for `video_ids`. The same holds during class: session-by-id answers with `video_ids: []` and the nested `live` (`status: 1`, the same id as the live row). **The course's session list leaves the session out until it is recorded** (`/v1` with a token), so a class in progress is found only through the live list or its ids. Not yet observed: a just-ended row, and `video_ids` filling in.

**`GET /v1/course/graph/list`** (unused by us) — bare array, anonymous, grouped by college. Each element is `{ college: { code, name }, list: [ course… ] }` where each `list[]` course is a graph-flavoured row (`class_number`, `credit`, `duration`, `comment`, `graph: { graph_gid }`, `professors` as **strings**). v1 returned one more college group than v2 (16 vs 15) on the probe; we read neither.

## 6. Recorded VOD and the CDN

### `GET /v1/auth/video/token?id=0`

Anonymous. `id=0` is what we send (the official site sometimes sends a badge; `0` is accepted). Returns a **16-char** token, `now` / `expired_at` unix seconds, TTL **600s**. Relay caches it under a synthetic key with expiry minus 30s (floor 60s). Desktop caches per login token with a configurable refresh window.

```json
{ "code": 0, "data": { "token": "<16-char>", "expired_at": 1788945263, "now": 1788944663 } }
```

### `GET /v1/video?id=450101`

Anonymous. Desktop calls it for the mic URL of a video no `/v1` session list read has answered (`getVideoAssets`: rows from the `/v2` or index fallback, or a video whose list was not read; [requests.md](requests.md) D6) and for download by session id (`getSessionDownloadInfo`, session-by-id → `video_ids[0]` → here), since session-by-id only returns `video_ids`. The web calls it for the mic URL of a video no `/v1` list read on the page has answered ([requests.md](requests.md) §5) and for a cold player link (`getSessionById`, same two hops):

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
- **Download** is `main/video/audioDownloadService.ts`, not the m3u8 downloader (no signing, no playlist, no ffmpeg). It writes `<outputDir>/audio_…__c<course>s<session>.aac` via a `.part` temp, and shares the intranet-aware axios factory (`createIntranetAxios` in `main/infra/intranetTransport.ts`) with the m3u8 path so the campus host rewrite applies. Its `DownloadItem.videoType` is `'audio'`; `download:cancel` routes by which service owns the id.
- **Playback** proxies it at `GET /audio?originalUrl=` on the local video proxy — unsigned, but proxied so intranet mode can rewrite the host. Range is forwarded and 206 passed through. The proxied URL is exposed as a sibling `audioUrl` on `VideoPlaybackUrls`, never as a `streams` entry (`streams` is the *video* stream list, enumerated by the stream picker and by the task queue).
- **On disk** it is a first-class Lectures asset: `[vtype=audio]`, counted in FILES, never in "Dual", and never a poster source or a `<video>` source.

### Empty playlists

A failed Yanhekt transcode is still HTTP 200: `#EXT-X-TARGETDURATION:0` and one zero-length segment. hls.js raises no error, so without a check the player spins and the downloader hands an empty file to FFmpeg. `@common/recordingProblems` (`detectEmptyPlaylist`) is what the desktop task queue and m3u8 downloader check. The player guard (`attachEmptyRecordingGuard`) lives in the `videoErrorRecovery` drift pair, so the web player stops the same way. Say so and stop; do not retry.

### Path encrypt + query signature

Used by desktop `videoProxyService` / `m3u8DownloadService` and by the web Worker's `/hls/` routes (`web/src/lib/yanhektSignature.ts`). The SPA does not sign; it asks the Worker.

1. Path: insert `md5(VIDEO_MAGIC + "_100")` = `c3d47d7b3aa8caf2983b313cb6cd142f` immediately before the filename.
2. Query: `Xvideo_Token` (from the token endpoint), `Xclient_Timestamp`, `Xclient_Signature = md5(VIDEO_MAGIC + "_v1_" + timestamp)`, `Xclient_Version=v1`, `Platform=yhkt_user`.

```
https://cvideo.yanhekt.cn/vod/…/Video1/c3d47d7b3aa8caf2983b313cb6cd142f/Video1.m3u8
  ?Xvideo_Token=…&Xclient_Timestamp=…&Xclient_Signature=…&Xclient_Version=v1&Platform=yhkt_user
```

A CDN **403** means the video token or signature was rejected. Retry: drop the cached token, re-mint, re-sign (desktop and the web Worker: up to 3 attempts). Never send the user Bearer to `cvideo`.

Live `clive*.yanhekt.cn` URLs play **unsigned**. Desktop may rewrite the host to a campus-intranet IP and bind the NIC; web plays the raw URL.

## 7. Account, notes, MinIO, logout

### `GET /v1/user`

Strict auth. Desktop/web read `badge`, `nickname`, `gender`, `phone`. Probe keys (values redacted): `id`, `badge`, `nickname`, `gender`, `phone`, `avatar`, `email`, `university_id`, `type`, `supervisor`, `password_first`. Unauth: `61101113`.

### `GET /v1/cas/logout`

Best-effort revoke. Desktop `ApiClient.revokeToken` / web `revokeToken` fire-and-forget so local sign-out never waits. `deactivate` / account-switch **must not** call this (token stays valid for the other account). Live response: `{ "code": 0, "message": "", "data": { "success": true } }`. A subsequent `GET /v1/user` with the same Bearer is `61101113`.

### Notes (`/v1/note*`) — always auth, `61101113` if not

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

Write payloads come from the web `notesClient.ts`. Content writes (`PUT /v1/note/content`) fail with `12101114` (`displayable: false`, Yanhekt's own runtime error), which is why the desktop does not edit Yanhekt notes; note reads, creation, title change, deletion and image upload work.

**Title limit (`PUT /v1/note`).** The limit is **80 characters**, not bytes: 80 ASCII characters and 80 Chinese characters (240 bytes) both save and read back exactly. 81 of either is refused with **HTTP 200** and a non-zero envelope code, and the note keeps its previous title:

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

### `POST /v1/minio/upload`

Auth. `multipart/form-data`: `file` (image blob), `bucket=notes`. Response `{ host, path }` → public URL `host+path` on `coss.yanhekt.cn` (same bytes hash to the same URL). Worker forwards body + `Content-Type` verbatim.

Public reads need no auth:

- `GET https://coss.yanhekt.cn/images/{YYYY}/{M}/{md5}.png`: 200 with CORS for the calling origin; a key that does not exist is 404 `NoSuchKey`.
- Listing the bucket (S3 ListObjectsV2, `GET /images?list-type=2…`) is refused: 403 `AccessDenied`. So a key is read only when its folder and full md5 are known.
- Default cover `https://coss.yanhekt.cn/images/front_cover.png`

## 8. Campus CAS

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

Desktop parks the live CAS cookie jar in memory for 300s (dies on renderer reload). Web AES-GCM-seals that bag into a `resumeToken` (`SSO_RESUME_KEY`; unset → 2FA accounts fall back to token-paste). No device is remembered: BIT's trusted-device manager is switched off, so sign-in sends `trustDevice: false` and keeps no device cookies; expect a code on most sign-ins. Browser login / paste-token remain the escape hatch.
