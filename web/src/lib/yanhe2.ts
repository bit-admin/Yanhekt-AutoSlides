// How this Worker talks to Yanhe 2.0 (aita.yanhekt.cn): the origin and the
// request headers, shared by the /api/yanhe2 proxy and the campus sign-in's
// infosimple check.
//
// aita takes the JWT the browser holds as `Authorization: Bearer` and checks
// it itself; nothing here keeps or logs it. Unlike the desktop app, a Worker
// cannot reach the campus intranet, so every request goes to the public host.

export const AITA_ORIGIN = "https://aita.yanhekt.cn";

/** BIT's tenant on aita; infosimple refuses a session from any other. */
export const AITA_TENANT_ID = 21;

/** Same shape check as `web/shared/yanhe2Session.ts`. */
export const YANHE2_JWT_RE = /^[\w-]+\.[\w-]+\.[\w-]+$/;

export function aitaHeaders(jwt: string): Record<string, string> {
  return {
    Authorization: `Bearer ${jwt}`,
    Accept: "application/json",
    "tenant-id": String(AITA_TENANT_ID),
  };
}
