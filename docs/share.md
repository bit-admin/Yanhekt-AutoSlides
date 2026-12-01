# `share/`: share viewer, Index API, Index site

One Worker on `share.ruc.edu.kg` serves three things: the `/v1` slide share viewer and its small API, the **Index API** (`/api/*`) over the D1 database `yanhekt-index` that [`indexer/`](../indexer/README.md) fills, and the **Index site** at `/`, a course lookup that reads only that API. The user-facing explanation (in Chinese) is [`share/README.md`](../share/README.md); the API contract is [`share/docs/api.md`](../share/docs/api.md).

```
share/
├── src/                    v1 viewer (React) + Worker entry
│   ├── worker.ts           routing, v1 APIs, short-link shell, /v2 → 410
│   ├── api/                Index API: router + data-version cache, search (D1), params, ranking, Yanhekt details
│   ├── indexer/            byte-identical copies of indexer/src (never edit here)
│   ├── lib/                shareLink / shareTimeline / shareResolve / term (drift copies), yanhekt.ts, runtime.ts
│   └── resolver.ts         COSS ListObjectsV2 → full image URLs
├── site/                   Index site (React + Vite, zh/en): Home, Results, Course
├── demo/                   viewer demo (/demo/v1/)
├── docs/api.md             Index API contract
├── wrangler.example.jsonc
└── README.md
```

| Surface | Vite config | Output | Role |
|---|---|---|---|
| v1 viewer | `vite.config.ts` (`base: '/v1/'`) | `dist/v1/` | Decode `#fragment` or `/v1/s/<id>`, render slides, ZIP/PDF/timeline download |
| Index site | `vite.site.config.ts` | `dist/` root | `/`, `/search`, `/course/{id}` |
| Demo | `vite.demo-v1.config.ts` | `dist/demo/v1/` | Screenshots and public demo |

The build also copies `public/` to `dist/` so `/favicon.*` resolves at the root. Static assets are served by Cloudflare's asset layer **without invoking the Worker**; the Worker runs only for the APIs and the short-link and site shells.

The package is self-contained: it imports nothing from `autoslides/src` or `indexer/src`. `src/lib/copies.test.ts` pins slide naming and the hardcoded Yanhekt client signature.

## Commands

```bash
cd share
cp wrangler.example.jsonc wrangler.jsonc   # SHARE_KV id, yanhekt-index D1 id, WEB binding, domain
npm run dev | dev:site      # Vite for the viewer / the Index site
npm run build               # clean + viewer + site + root favicons + demo
npm run preview             # wrangler dev
npm run typecheck && npm test
npm run deploy
```

Local Index testing: `cd indexer && npm run dump -- --reset --out <dir>`, then `npx wrangler d1 execute yanhekt-index --local --file=<dir>/0001.sql` and `npx wrangler dev --local` (always `--local`).

## v1 viewer and API (`src/worker.ts`)

| Method | Path | Behaviour |
|---|---|---|
| `POST` | `/v1/api/shorten` | `{ fragment }` → KV short id. At most 8192 bytes; must pass `decodeSharePayload` |
| `GET` | `/v1/api/get?id=` | `{ fragment, meta }` |
| `GET` | `/v1/api/meta?courseId=&sessionId=` | `{ ok, meta }`, Cache API 3600 s |
| `GET` | `/v1/s/<id>` | The v1 SPA shell via `ASSETS` |
| any | `/v2/*` | 410 `{ error: 'retired' }` (the old public Index; old builds still call it) |

Long `/v1/#…` links decode **locally**, then call `/v1/api/meta` once. Both APIs read titles from Yanhekt anonymously. When the Index stands in for an unavailable course and Yanhekt supplied no session title, the Worker uses `第N次课` if the session is in that course's indexed list (`N` is its 1-based position in ascending session id order, not an official title or week number). KV `SHARE_KV` holds short links only. The payload format and image resolution are in [slides.md §4](slides.md#4-share-links).

## Index API (`src/api/`)

Paths (full contract in [`share/docs/api.md`](../share/docs/api.md)): `GET /api/search`, `GET /api/courses/{id}/sessions`, `GET /api/terms` (from the Worker var `INDEX_TERMS`, edited and redeployed each term), and `GET /api/courses/{id}/yanhekt[/sessions]`, which reads Yanhekt's details live through the web Worker's `/api/yanhekt` proxy over the `WEB` binding (at most 30 sessions per call, because one request may run at most 32 Workers). Anything else under `/api/` is a 404. Paths stay unversioned; changes are additive.

- **The D1 layout is the indexer's** (`indexer/src/d1model.ts`): a slim projection of the local crawl database, sized for D1's free plan (500 MB, 100k rows written and 5M read per day). `courses` carries each course's `session_ids`; there is no sessions table. The Worker never writes it. `src/api/testDb.ts` seeds an in-memory `node:sqlite` through the indexer's own upload statements, so a layout change breaks share's tests.
- **Search never scans a table, and reads one term.** `course_grams` (`term`, `gram`, `course_id`; primary key in that order, `WITHOUT ROWID`) holds CJK 2-character pieces of course and teacher names and `w:` + other words of them per term, plus `n:` + registrar code under the empty term. Both sides split text with `indexer/src/grams.ts`; a search word is looked up by non-overlapping pieces (`大学物理` → `大学`, `物理`). Round 1: one batch reading at most 33 entries per key, plus the whole query as registrar code or course id. Round 2: the smallest complete key's courses by id; only if every key is common, an `INTERSECT` of all keys in D1. **Never add a query that scans `courses`.**
- **Verification mirrors the grams** (`searchRank.ts` `scoreWord`, drift-paired with the desktop's local search): a CJK word must be contained in the name or a teacher; another word must start a word of them; 1-character words and English filler words only narrow; word matches count only in the searched term. A query that is a course's whole registrar code (`number`, = Yanhe 2.0 `kcwybm`) or its id matches in any term. Keep `number` in D1: it is how courses are matched between Yanhekt and Yanhe 2.0 for terms Yanhekt's own search no longer lists.
- **Search rules (owner):** `q` is 2–64 characters, at most 6 words, AND; exactly one term per word search, and `term` may be left out only for an identifier query; minimal answers (ids + card fields; clients read details by id); no course code, schedule, college, level or category in D1 or the index endpoints; teachers are names only. A pasted session link is refused.
- **Terms are ours:** `courses.term` (`2026-2027-1`) is computed by the indexer from `school_year` + `semester`, never from Yanhekt semester tag ids.
- **Cache until the next upload.** Each upload writes `meta.data`; the router reads it at most once a minute per instance and puts it in every Cache API key (edge TTL a week), so cached answers stay valid until the data changes. Browser `max-age=300`.
- **D1 allows 100 bound parameters per query.** Id lists are passed as one JSON string and read with `json_each(?)`.
- **Yanhekt answers** on the `/yanhekt` endpoints: only the resource's not-found code (`12111010` course, `12121010` session) is `gone`; `12121028` is `expired`; anything else is `unavailable` and not cached.

## Index site (`site/`)

React + Vite, zh/en. It reads only the Index API; the browser never calls Yanhekt. Course pages link into the desktop app with `autoslides://` deep links (navigation only).

## Tests

`src/api/searchParams.test.ts` (validation, normalisation, cache key), `src/api/search.test.ts` (matching, term scoping, ranking, result shape, rarest-key path vs intersection, rows read, session lists, against in-memory `node:sqlite`), `src/api/yanhekt.test.ts`, `src/worker.test.ts` (routing, `/v2` 410, `/api` errors, data-version cache), `src/resolver.test.ts`, `src/lib/copies.test.ts`.
