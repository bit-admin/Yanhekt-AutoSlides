# `share/`: slide viewer and Index site

A static Worker with no code serves two frontends from one `dist/`: the `/v1` slide share viewer and the **Index site** at `/`, a course lookup. It answers on two hostnames, `share.yanhekt.org` (the viewer) and `search.yanhekt.org` (the Index site); both serve the same files. Every request is an asset request, so none counts as a Worker request.

Their API is the web Worker's ([web.md](web.md#slide-share-short-links)): the web Worker's wrangler config routes `/api/share/*` on the share hostname and `/api/index/*` on the Index hostname to itself. On the same hostname a route takes precedence over a custom domain, so both frontends call their API same-origin. The share frontend calls only `/api/share/get` and `/api/share/meta`; the desktop app shortens and looks up links through `api.yanhekt.org`, and builds the short link on the share hostname from the id it gets back. The Index API contract is [index-api.md](index-api.md); the user-facing explanation (in Chinese) is [`share/README.md`](../share/README.md).

```
share/
├── src/                    v1 viewer (React)
│   ├── lib/                shareLink / shareTimeline / term (drift copies), files, pdf, zip
│   ├── lib/courseIndex/    searchParams.ts, an identical copy of the web Worker's (the site's query helpers)
│   ├── indexer/            grams.ts, an identical copy of indexer/src (never edit here)
├── site/                   Index site (React + Vite, zh/en): Home, Results, Course
├── public/                 root favicons, _redirects, _headers, robots.txt
├── wrangler.example.jsonc  assets only, two custom domains
└── README.md
```

| Surface | Vite config | Output | Role |
|---|---|---|---|
| v1 viewer | `vite.config.ts` (`base: '/v1/'`) | `dist/v1/` | Decode `#fragment` or `/v1/s/<id>`, render slides, ZIP/PDF/timeline download |
| Index site | `vite.site.config.ts` | `dist/` root | `/`, `/search`, `/course/{id}` |

The build copies `public/` to `dist/` once, so `/favicon.*`, `/_redirects`, `/_headers` and `/robots.txt` sit at the root.

**Not indexed.** Both hostnames ask search engines to stay out: the two HTML shells carry `<meta name="robots" content="noindex, nofollow">` and `public/_headers` sends `X-Robots-Tag: noindex, nofollow` on everything. `public/robots.txt` allows crawling on purpose (a crawler barred by robots.txt never reads the noindex), and its presence keeps the fallback from answering `/robots.txt` with the Index site's HTML.

**Routing without code.** `not_found_handling: "single-page-application"` serves `dist/index.html` (the Index site shell) for any path that is not a file, which covers `/search` and `/course/{id}`. `public/_redirects` rewrites `/v1/s/*` to `/v1/` (status 200, the URL stays), so a short link gets the viewer shell, which reads the id from the path. Both sites are served on both hostnames, but an inline script in the Index site shell's `<head>` checks the hostname: on `share.` (where no Index API is routed) it sends the same path, query and hash to `search.` before the site loads, so `share.yanhekt.org/` opens `search.yanhekt.org/`.

The package imports nothing from another package. `src/lib/copies.test.ts` pins slide naming.

## Commands

```bash
cd share
cp wrangler.example.jsonc wrangler.jsonc   # your two hostnames
npm run dev | dev:site      # Vite for the viewer / the Index site (dev:site proxies /api to the web Worker on :8787)
npm run build               # clean + viewer + site + root files
npm run preview             # wrangler dev over dist/
npm run typecheck && npm test
npm run deploy
```

## v1 viewer

Long `/v1/#…` links decode **locally**, then call `/api/share/meta` once; short links call `/api/share/get`. The payload format and image resolution are in [slides.md §4](slides.md#4-share-links).

## Index site (`site/`)

React + Vite, zh/en. It reads only the Index API (`/api/index/*`); the browser never calls Yanhekt. `site/query.ts` uses the API's own query rules (`src/lib/courseIndex/searchParams.ts`), so it decides the same way whether a query is an identifier. Course pages link into the desktop app with `autoslides://` deep links (navigation only).

## Tests

`src/lib/copies.test.ts`. The Index API's tests live with it in `web/`.
