// Every Yanhe 2.0 (aita.yanhekt.cn) endpoint the web app may reach through
// /api/yanhe2, in one table, like `yanhektEndpoints.ts` for Yanhekt.
//
// Two differences from the Yanhekt table:
// - Paths match exactly. aita's are flat endpoints that take a query, not
//   trees with ids in the path, so no row allows anything below itself.
// - Each row says whether it reads or changes the account. On aita a GET can
//   be a write (`course-collect/down` adds a bookmark), so the method alone
//   does not tell; the desktop app keeps the same split
//   (`YANHE2_READ_PATHS` / `YANHE2_WRITE_PATHS` in its `yanhe2Http.ts`).
//
// The caller's Bearer (the aita JWT) always goes upstream: aita answers
// nothing without it. yanhe2Endpoints.test.ts fails when the frontend names a
// path the table lacks; add a row here for a new client call.

export type Yanhe2Effect = "read" | "write";

export interface Yanhe2Endpoint {
  method: "GET";
  path: string;
  effect: Yanhe2Effect;
  /** Why it is here, or what it is for. */
  note: string;
}

export const YANHE2_ENDPOINTS: readonly Yanhe2Endpoint[] = [
  { method: "GET", path: "/userapi/v1/infosimple", effect: "read", note: "the session's account: checks the JWT and gives the ids later requests need" },
  { method: "GET", path: "/vlabpassportapi/v1/account-profile/course", effect: "read", note: "My Courses (with force_mycourse=1): the enrolled courses of every term, for the Recorded list's earlier terms" },
  { method: "GET", path: "/courseapi/v3/multi-search/get-course-detail", effect: "read", note: "one course: its registrar number (kcwybm) when My Courses leaves it out, and its sessions, for the one a Yanhekt lecture is" },
  { method: "GET", path: "/courseapi/v2/schedule/search-term", effect: "read", note: "the terms aita knows, to narrow a course search to one term" },
  { method: "GET", path: "/courseapi/v3/multi-search/get-course-list", effect: "read", note: "the course catalogue by name, to find a Yanhekt course's Yanhe 2.0 twin by registrar number (kcwybm)" },
  { method: "GET", path: "/pptnote/v1/schedule/search-ppt", effect: "read", note: "the slides aita detected on one session's screen recording, shown under the Yanhekt player as Server Slides" },
  { method: "GET", path: "/courseapi/v3/web-socket/search-trans-result", effect: "read", note: "one session's speech transcript (format=json), for Server Transcript and captions under the Yanhekt player" },
  { method: "GET", path: "/courseapi/v3/course-collect/lists", effect: "read", note: "「我的收藏」, the account's course bookmarks (every term), which Subscribed syncs with" },
  { method: "GET", path: "/courseapi/v3/course-collect/down", effect: "write", note: "adds a bookmark, or with cancel=1 removes it: a subscription made or ended on this site" },
];

/** The row a request falls under, or null when the proxy must refuse it. */
export function yanhe2EndpointFor(method: string, path: string): Yanhe2Endpoint | null {
  return YANHE2_ENDPOINTS.find((e) => e.method === method && e.path === path) ?? null;
}
