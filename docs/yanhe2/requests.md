# Yanhe 2.0 requests on the desktop: layers, rules, callers

How the desktop main process asks Yanhe 2.0 (`aita.yanhekt.cn`) for JSON,
how it fetches aita's media, and what keeps new code on that path. The
endpoint contract itself (envelopes, fields, measurements) is
[api.md](api.md). Code: `autoslides/src/main/platform/yanhe2/`.
The Yanhekt counterpart is [Yanhekt requests](../yanhekt/requests.md).

Yanhe 2.0 needs no source order: every question has one endpoint, and aita
serves every term the same way (there is no "earlier term" refusal). So the
decisions here are about **which paths may be asked at all**, **how an
answer is judged**, and **which route a request takes**.

## 1. Layers

| Layer | File | Job |
|---|---|---|
| Transport | `platform/intranetApiTransport.ts` | Route (intranet or public), retries, connect timeouts; installed with `routeYanhe2Through` at startup. Shared with Yanhekt. |
| Sender | `yanhe2/yanhe2Http.ts` | The only code that sends aita JSON: the path tables (§2), headers (`Authorization: Bearer`, `Accept`, `tenant-id`), `maxRedirects: 0`, read vs write effect, and the answer kinds (§3). |
| Endpoints + parsers | `yanhe2Api.ts`, `yanhe2Calendar.ts`, `yanhe2Curriculum.ts`, `yanhe2Search.ts`, `yanhe2Playback.ts`, `yanhe2Slides.ts`, `yanhe2Transcript.ts`, `yanhe2Bookmarks.ts` | One feature each: build the params, call the sender, parse the body into plain rows (`@common/yanhe2*`). Parsers are pure and unit-tested; bodies are never logged (names, badges, phone). |
| Front | `yanhe2/yanhe2Service.ts` | The one object the rest of main asks. Checks renderer input, reads with the account's live session (`read`), and turns a refused token into the expired marker (`settle`, §3). |
| Cross-site | `yanhe2/yanhe2TwinResolver.ts` | The Yanhekt lecture of a Yanhe 2.0 one (registrar number `kcwybm` = Yanhekt `number`, then the start time; for a class being watched live, the broadcast on Yanhekt's live list with that number and start): asks `Yanhe2Service` and the Yanhekt `ApiClient`, never a URL. |

The renderer never asks aita itself; it goes through IPC (`ipc/yanhe2Ipc.ts`)
to `Yanhe2Service`. The four page reads (day, week, my courses, course
detail) plus terms and course search sit behind the renderer request cache
(`features/yanhe2/yanhe2Reads.ts`). The JWT stays in main.

## 2. What may be asked

`yanhe2Http.ts` holds the whole list. A caller names a path from it, never a
URL, so nothing reaches an endpoint by accident.

- **`YANHE2_READ_PATHS`**, sent with `readYanhe2` (judged, §3) or
  `readYanhe2Response` (status and body as they came; only the profile
  check uses it): `profile` (`/userapi/v1/infosimple`), `dayList`,
  `weekSchedule`, `subInfo`, `myCourses`, `courseDetail`, `courseSearch`,
  `terms`, `slides`, `transcript`, `bookmarks`.
- **`YANHE2_WRITE_PATHS`**, sent with `writeYanhe2` only: `bookmark`
  (`course-collect/down`).

**On aita a GET can write.** `course-collect/down` adds a bookmark,
`learn-record` writes a watch position, and `pptnote/v1/searchlist` (the
site's search box) appends to the account's search history. So a GET is
put on the read list only when it is known not to change the account; the
others stay off the app's lists altogether (`learn-record`, `searchlist`)
or go on the write list. A write is sent with `effect: 'write'`: the
transport never resends one that may have arrived (`IntranetApiTransport.send`,
`effect`: a write waits for a current route and goes to the public host
only when it was certainly not sent). `@common/requestEffect` is the matching table for the
Developer API console.

## 3. Answers

`readYanhe2` / `writeYanhe2` answer one of:

| Kind | When |
|---|---|
| `ok` | 2xx with a JSON body. Envelope codes (`code: 1000`, `{code: 10002}` = no transcript, `课表为空` = empty week…) are the feature parser's to read. |
| `rejected` | 401 or 403: the token is not accepted (a bare 403 with an empty body). |
| `network` | No answer came back. |
| `failed` | Any other status, or a 2xx that is not JSON (a login page). `detail` names the path and status for the log, never the body. |

`Yanhe2Service.settle` turns `rejected` into the expired marker, but only
when the account's stored row still holds the token the request was sent
with (a new sign-in in the meantime answers `failed`, retryable, and keeps
the new session). Every read passes through `read(account, stored => …)`,
which also answers `signed_out` when there is no live session.

The profile check (`fetchYanhe2Profile`, sign-in and `yanhe2:check`) judges
its own answer: a 2xx without JSON there is `network` (keep the session),
not a failed read.

## 4. Routes

| What | Path through |
|---|---|
| JSON | `yanhe2Http.ts` → the shared `IntranetApiTransport`. Callers name the public URL; the transport maps the host and falls back to the public one in Auto mode. |
| Playback media (`/play/` HLS, MP4, AAC; `/live/`) | The local video proxy (`video/videoProxy/yanhe2Play.ts`): signs each path at request time, adds the Bearer for `/live/`, takes the intranet route (`getAlongRoute`). The renderer only ever gets proxy URLs. |
| Slide images (`/ai-nginx/`) | The proxy's `yanhe2-slide` route for display; `createIntranetAxios` for Save Slides. |
| Downloads (camera HLS, screen MP4, mic AAC), caption sync audio | `createIntranetAxios` with a route snapshot (`Yanhe2DownloadService`, `yanhe2CaptionSyncService`). |
| Sign-in | Not routed (owner): the SSO leg (`campusSso/yanhe2Leg.ts`) and the browser sign-in webview. |

Anything carrying the JWT or a `/play/` signature keeps `maxRedirects: 0`.

**What each request carries.** Only what aita checks for it ([api.md](api.md) §2.2, §6.3, §6.4), except that live requests send the Referer without it being known to be checked. No cookie goes out with any of these; the `_token` cookie is read once, at sign-in, to get the JWT.

| Request | Bearer (JWT) | `t` in the query | Referer |
|---|---|---|---|
| JSON | yes | — | — |
| Recording playlist, segment, MP4 (`/play/`) | — | yes, one per path | yes |
| Mic AAC (`/play/…/SubAudio/`) | — | — | yes |
| Live playlist, segment (`/live/`) | yes | yes, one per path | yes |
| Slide image (`/ai-nginx/`) | — | — | — |

Settings → Network "Anonymous API requests" (`preferAnonymousApiRequests`) applies to Yanhekt only. Nothing here reads it: whatever identifies the account is required, and `t` names the account even where no JWT is sent.

## 5. Enforced

- **ESLint `YANHE2_BAN`** (`autoslides/eslint.config.mjs`) refuses an
  `https://aita.yanhekt.cn` URL, or an import of `YANHE2_ORIGIN`, anywhere
  in main outside `platform/yanhe2/`. Exceptions: the media proxy
  (`yanhe2Play.ts`, `devPlaybackUrl.ts`), the Developer API console (sends
  what the developer typed, to aita only), campus SSO and the intranet
  address table.
- **`yanhe2Routing.test.ts`** fails when Yanhe 2.0 code (any main file with
  `yanhe2` in its path) opens its own connection (`fetch`, `axios`,
  `httpClient`, `https.request`…), except the sender's default before the
  transport is installed.

## 6. Adding an endpoint

1. Check in [api.md](api.md) whether the GET changes
   anything. A read goes on `YANHE2_READ_PATHS`, a write on
   `YANHE2_WRITE_PATHS`; never a generic path helper.
2. Write the fetch + pure parser in the feature's module (or a new
   `yanhe2<Feature>.ts`), returning `Yanhe2Fetched<Row>`; test the parser
   with recorded shapes (no real names or ids).
3. Add a `Yanhe2Service` method: check the renderer's input, then
   `return this.read(account, (stored) => fetchX(stored.jwt, …))`.
4. Media for the player goes through the proxy; a bulk file through
   `createIntranetAxios`.
