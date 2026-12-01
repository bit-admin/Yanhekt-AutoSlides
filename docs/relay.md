# `relay/`: recorded HLS proxy

A cloud port of the desktop's `autoslides/src/main/video/videoProxyService.ts` on `relay.ruc.edu.kg`: it signs Yanhekt's **recorded** VOD (`cvideo.yanhekt.cn`) so any HLS player can stream it. Live streams play unsigned from the CDN and are out of scope. The web client streams through it ([web.md](web.md#relay-policy)). User and deploy notes: [`relay/README.md`](../relay/README.md).

The internal Worker and package name is still **`yanhekt-proxy`** (only the directory is called `relay/`); the web Worker's `RELAY` service binding must use that name.

```
relay/
├── src/index.ts           routes, cache, rewrite, 403 retry, progress piggyback
├── src/yanhekt.ts         signMediaUrl / getClientSignature (drift group yanhektCrypto)
├── src/md5.ts             pure-JS MD5 (Workers have no MD5)
├── src/placementRegions.ts
├── src/*.test.ts
├── public/                index.html test player, cf.txt, _headers, placement.json
└── wrangler.example.jsonc
```

No D1, no KV. State is the Cache API plus in-isolate `inflight` coalescing.

## Commands

```bash
cd relay
cp wrangler.example.jsonc wrangler.jsonc   # set your own domain
npm run dev          # stamps public/placement.json, then wrangler dev :8787
npm run typecheck && npm test
npm run deploy
```

## Routes

| Path | Cost | Behaviour |
|---|---|---|
| `GET /` | asset, no Worker | Test player |
| `GET /cf.txt` | asset, no Worker | Body `ok\n`. CORS `*` + `Access-Control-Expose-Headers: x-client-asn` via `public/_headers` |
| `GET /playlist?u=&t=` | Worker | Fetch + sign the m3u8, rewrite child URLs onto this origin |
| `GET /segment?u=&t=` | Worker | Fetch + sign media; Range passthrough |

`/cf.txt` is a **reachability beacon**. The web client fetches it credential-less when recorded playback fails; a challenge page carries no CORS headers, so the fetch rejects, and that is how "blocked" is told apart from a media error.

## Gates (before cache or upstream)

1. `t` must match `/^[0-9a-f]{32}$/i`, else **403** `Invalid login token`. Junk must not ride the shared cache.
2. The host of `u` must be `yanhekt.cn` or `*.yanhekt.cn`, else **403** (open-proxy guard). Redirects are followed at most 3 hops, each checked the same way and never https → http; otherwise 502.

`t=` is a **format gate**, not sent to the CDN and not used to mint the video token. It is rewritten into every playlist URL so later `/segment` hits keep the same check. Treat generated URLs as secrets: any well-formed 32-hex `t=` can use the shared cache and the anonymous video token.

`&nocache=1` bypasses the VOD cache read **and** write; `/playlist` carries it into child URLs.

## Shared anonymous video token

`GET https://cbiz.yanhekt.cn/v1/auth/video/token?id=0` with the client signature headers and **no** user Bearer. Cached under a synthetic key with TTL = Yanhekt's expiry minus 30 s (floor 60 s). Concurrent mints in one isolate share one Promise; `tokenGeneration` stops a mint begun before a rejection from being cached.

## Shared VOD cache

Recorded content is token-independent and immutable. Cache keys are `md5(upstream URL)` alone (playlists and full **200** segment bodies), TTL 6 h, per-PoP best-effort. Segment responses `tee()` one branch to the client and one into the cache (`waitUntil`). Range misses that come back as 206 are **not** cached (the Cache API rejects 206). Playlists are read up to 4 MB and never from a non-200 body; segments over 64 MB stream uncached.

## 403 retry

Up to **3** attempts: drop the cached token, mint a fresh one, re-sign, retry. A 403 surfaces only after that.

## Watch progress piggyback

The web player's watch position rides segment requests instead of a billed heartbeat ([yanhekt/requests.md §6](yanhekt/requests.md#6-watch-progress)). An optional `&sid=<session id>` on `/playlist` is carried into every rewritten line; a segment request that also has `&p=<seconds>` makes the relay `PUT /v1/course/session/user/progress` inside `ctx.waitUntil` with `t=` as the Bearer: the one place `t=` reaches Yanhekt, and only when the caller opts in. A Worker `fetch` is a subrequest, so this costs no extra request. Bad or missing params mean no report, never a 400. `sid` and `p` never reach the cache key (a test pins that). A URL with `sid=` also lets its holder overwrite that account's position.

## Tests

`yanhekt.test.ts`: golden magic, client signature, path hash, `signMediaUrl`. `index.test.ts`: stubbed `caches` + `fetch` for the token gate, host filter, 403 re-mint, `nocache`, cache hits, `rewriteM3u8` including `#EXT-X-KEY`, and the progress piggyback.
