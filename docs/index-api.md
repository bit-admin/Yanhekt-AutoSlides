# Index API

The Index API answers questions about Yanhekt courses from our own copy of the catalogue: the `yanhekt-index` D1 database, which [`indexer/`](../indexer/) fills by walking session ids without logging in. It is served by the web Worker ([`web/`](../web/), `src/routes/courseIndex.ts`) under `/api/index/`, on the web app's own hostname and on the Index site's (`search.yanhekt.org`, whose `/api/index/*` is routed to the web Worker).

It is deliberately small: it returns course ids and the few fields needed to show a match, plus each course's session ids. Everything else about a course or a session (times, titles, recordings) comes from Yanhekt, which serves it by id without login. A client can read it there itself, or, for a course the index holds, through [`/api/index/courses/{id}/yanhekt`](#get-apiindexcoursesidyanhekt), which reads Yanhekt live. Only the list of a course's sessions needs our crawl.

- **Read-only, no auth.** Same-origin only (no CORS headers): it is meant for the web app and the Index site. The desktop app reads the same paths through `api.yanhekt.org`. Access may also be limited at the edge, so a script can get a challenge page instead of JSON.
- **Our model, not Yanhekt's.** Terms are named by academic year and semester (`2026-2027-1`), never by Yanhekt's semester tag ids.
- **As fresh as the last upload.** The index is updated when a crawl is uploaded (at most a few times a day). Courses and sessions Yanhekt has not shown the crawler yet are missing.

## Paths

| Path | Status |
|---|---|
| `GET /api/index/search` | search courses in one term |
| `GET /api/index/courses/{id}/sessions` | a course's session ids |
| `GET /api/index/courses/{id}/yanhekt` | Yanhekt's details for the course, read live |
| `GET /api/index/courses/{id}/yanhekt/sessions` | Yanhekt's details for its sessions, 40 at a time |
| `GET /api/index/terms` | the terms the index holds, and when it was last updated |
| `/api/index/*` (anything else) | `404` |

The Index site (`/`, `/search`, `/course/{id}` on `search.yanhekt.org`) is a static page that reads this API.

The API is not versioned in the path. Changes will be additive (new fields, new parameters); a breaking change would move to new paths.

## `GET /api/index/search`

Finds **courses** (one row per course offering, i.e. one section in one term). A name or teacher search is within **one term**: searching all terms, or several at once, is not supported, so a client asks term by term. A course id or registrar code names one course by itself and needs no term.

```
GET /api/index/search?q=电路分析&term=2026-2027-1
GET /api/index/search?q=202620271MTH1000112
```

### Parameters

| Name | | |
|---|---|---|
| `q` | **required** | 2–64 characters, at most 6 words, and at least one word of 2+ characters. Empty searches are refused. |
| `term` | **required**, except for an identifier | exactly one term key, e.g. `2026-2027-1`, and one of the terms [`/api/index/terms`](#get-apiindexterms) lists. Leave it out when `q` is a course id, a course link or a registrar code (8+ characters, no spaces, with a digit); only that identifier is then looked up. |

Other parameters are ignored. There is no paging: one response holds the best 200 matches, and `total` says how many there are.

### How `q` matches

`q` is lowercased and split into words at spaces and punctuation, and also where Chinese meets Latin letters or digits: `Java程序设计` is the two words `java` and `程序设计`. Every word must match the course, in the requested term:

| Word | Matches | `match.fields` |
|---|---|---|
| Chinese (2+ characters) | the course name or a teacher's name **contains** it | `name`, `teacher` |
| Latin letters / digits (2+ characters) | a word of the course name or of a teacher's name **starts with** it | `name`, `teacher` |
| 1 character | only narrows what the other words found | |

Two whole-query identifiers match in **any** term, with or without `term` (the result's `term` says which):

| Query | Matches | `match.fields` |
|---|---|---|
| a course's registrar code (`number`), exactly, ignoring case | that course | `number` |
| a course id (digits), or a pasted `yanhekt.cn/course/{id}` link | that course | `id` |

So `大学物理 孙四美` finds 大学物理 courses taught by 孙四美. English course names, course codes (shared by every class of a subject) and session ids are not searchable; a pasted session link is refused with `bad-param`.

The registrar code is cbiz's `number`, which equals Yanhe 2.0's `kcwybm`, so pasting a `kcwybm` finds the matching Yanhekt course. Its formats vary (`20262027110099010101`, `202620271MTH1000112`, `20261-17-1709901-1781234567890`, 32 hex); it is matched as a whole string, never split or prefix-matched, like cbiz's own `keyword`.

**Order.** An id or registrar code match ranks first. Otherwise each word scores by where it hit (exact name > exact teacher > name prefix > name contains > teacher contains). Scores add up across words; a query that spells out the whole course name gets a bonus. Ties go to name order (pinyin), then the newer course id.

### Response `200`

```jsonc
{
  "query": { "q": "电路分析", "term": "2026-2027-1" },  // the search as understood (normalized); term null for an identifier lookup
  "total": 32,                     // all matches; results holds at most 200
  "truncated": false,              // true: over 5000 courses matched the words; only the newest 5000 were ranked
  "results": [
    {
      "id": 12345,                                 // Yanhekt course id
      "name": "电路分析基础",
      "number": "202620271199999999CX02",          // registrar code; = Yanhe 2.0 kcwybm; or null
      "term": "2026-2027-1",                       // or null
      "teachers": ["周五"],                      // names only; may be empty
      "sessionCount": 4,                           // session ids in the index
      "match": { "fields": ["name"] }
    }
  ]
}
```

No matches is a normal `200` with `total: 0` and empty `results`.

## `GET /api/index/courses/{id}/sessions`

```
GET /api/index/courses/12345/sessions
→ { "course": 12345, "sessions": [100101, 100102, 100103, 100104] }
```

The ids of the course's sessions, ascending. Fetch each session from Yanhekt (`/v1/course/session?session_id=`, no login) for its times, title and recordings. The list can lag behind Yanhekt for the newest days, and a session Yanhekt deleted may stay listed until the indexer notices. `404 not-found` for a course the index does not have.

## `GET /api/index/courses/{id}/yanhekt`

Yanhekt's own details for a course the index holds, read live from Yanhekt (no login involved) and trimmed to these fields.

```jsonc
GET /api/index/courses/12345/yanhekt
→ {
  "course": {
    "id": 12345,
    "nameZh": "电路分析基础",
    "nameEn": null,                                  // often missing on Yanhekt
    "code": "1000001",                               // the subject's course code, shared by every class of it; not the registrar code
    "level": "研究生",                                 // Yanhekt's level tag: 本科 or 研究生; or null
    "college": "信息与电子学院",                       // or null
    "collegeEn": "School of Information and Electronics",
    "image": "https://coss.yanhekt.cn/images/colleges/xinxi.png",  // course or college picture, or null
    "teachers": []                                   // names Yanhekt lists; often empty (the index's teachers are better)
  }
}
```

`404 not-found` for a course the index does not have (Yanhekt is not asked) or Yanhekt does not have. Cached for 6 hours.

An earlier term's course, which Yanhekt does not describe (`12121028` 课程已过期), answers the index's own name and teachers with every other field `null` and `"expired": true`.

## `GET /api/index/courses/{id}/yanhekt/sessions`

Yanhekt's details for the course's sessions, in the order of [`/sessions`](#get-apiindexcoursesidsessions), at most 40 per call. Ask again with `from` = `next` until `next` is `null`.

```jsonc
GET /api/index/courses/12345/yanhekt/sessions?from=0
→ {
  "course": 12345,
  "total": 6,                          // session ids the index holds
  "from": 0,
  "next": null,                        // `from` for the next call, or null after the last
  "sessions": [
    {
      "id": 100101,
      "title": "第1周 星期一 第1大节",
      "week": 1,
      "day": 1,                          // 1 = Monday … 7 = Sunday
      "startedAt": "2026-09-07 08:00:00", // China time (UTC+8), as Yanhekt gives it
      "endedAt": "2026-09-07 09:35:00",
      "room": "综教A101",                // or null
      "recorded": true                   // Yanhekt lists a recording (it may still be processing)
    },
    { "id": 100102, "error": "gone" },        // Yanhekt no longer has it (or it moved to another course)
    { "id": 100103, "error": "unavailable" }  // could not be read this time (Yanhekt down, including its gateway's "failed to invoke service"); ask again later
    // { "id": 100104, "error": "expired" }    // an earlier term's session: Yanhekt no longer shows it (课程已过期); it still exists
  ]
}
```

| Parameter | |
|---|---|
| `from` | optional, default `0`: the position in the session list to start at |

Every field but `id` may be `null`. Only the index's own session ids for that course are read. Yanhekt refuses earlier terms' courses and sessions to everyone with `12121028` 课程已过期: such a session is `expired`, and when a page's first session is, the whole page is (expiry is per course), read with one request. A page is cached for 30 minutes, except one with an `unavailable` session, which is not cached.

## `GET /api/index/terms`

```
GET /api/index/terms
→ { "updatedAt": 1792662506680, "terms": ["2026-2027-1", "2025-2026-2", "2025-2026-1"] }
```

The terms to offer for searching, newest first, and when the index was last uploaded (ms, or `null`). The list is a Worker setting (`INDEX_TERMS`), extended when a term's data reaches the index. A word search must name one of these terms; any other term is refused with `term-not-indexed`. A course id or registrar code lookup needs no term.

## Errors

Errors are JSON with a stable `error` code and a human `message`; parameter errors also name the `param`.

| Status | `error` | When |
|---|---|---|
| 400 | `query-required` | `q` missing or blank |
| 400 | `query-too-short` | fewer than 2 characters, or no word of 2+ characters |
| 400 | `query-too-long` | over 64 characters or 6 words |
| 400 | `term-required` | `term` missing and `q` is not a course id or registrar code |
| 400 | `term-not-indexed` | `term` is not one of the terms `/api/index/terms` lists (answered without reading the database) |
| 400 | `bad-param` | any other invalid parameter (see `param`): several terms, a malformed term, a session link, a non-numeric course id |
| 404 | `not-found` | unknown course (an unknown path answers the app's JSON 404) |
| 502 | `yanhekt-unavailable` | `/yanhekt` endpoints: Yanhekt did not answer; retry later |
| 405 | `method-not-allowed` | not `GET` |
| 500 | `internal` | the database failed; retry later |
| 503 | `index-binding-not-configured` | this deployment has no `YANHEKT_DB` binding |

```json
{ "error": "term-required", "message": "term is required, e.g. term=2026-2027-1", "param": "term" }
```

## Caching

The `/yanhekt` endpoints are cached for a fixed time (above), since Yanhekt changes on its own schedule. For the rest: every upload to the index sets a new data version. Answers are cached at the edge under the normalized request plus that version, so a repeated request is served from cache until the next upload, then answered fresh. Browsers may reuse a response for 5 minutes (`Cache-Control: public, max-age=300`). No CORS headers: same-origin only.

## Data source

The `yanhekt-index` D1 database, in the layout the indexer writes (`indexer/src/d1model.ts`; see the indexer README, "D1 layout"). The Worker only reads it, through the `YANHEKT_DB` binding.

| Table | Used for |
|---|---|
| `course_grams` | finding candidates: search keys by primary key `(term, gram, course_id)`, so a search reads only its term's entries |
| `courses` | what results show, and each course's `session_ids` |
| `meta` | the data version (`data`) that cache keys carry and `/api/index/terms` reports; read at most once a minute per Worker instance |

The `/yanhekt` endpoints read one `courses` row, then Yanhekt directly, without an account: `/v1/course?id=` for the course and `/v1/course/session?session_id=` for each session (one external subrequest each, which is what keeps a page at 40 on the Workers Free plan's 50).

A search never scans a table. It reads at most 33 entries per search key, then fetches the candidate courses of the rarest key. Only when every key is common in that term does it intersect all of their entries. On this term's data that is about 100–500 rows read for a typical search and about 1,200 at most, well within D1's free plan of 5M rows read per day.
