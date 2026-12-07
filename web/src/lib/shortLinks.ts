/**
 * Slide-share short links: a content-addressed id for a share fragment, kept
 * in KV (`SHARE_KV`). The viewer at `/v1/s/<id>` resolves one through
 * `GET /api/share/get`.
 */

/** The longest fragment accepted (about 1,000 slides with a timeline). */
export const MAX_FRAGMENT_BYTES = 32_768;
export const ID_LENGTH = 10;
/** What `GET /api/share/get?id=` accepts; ids are base62. */
export const SHORT_ID = /^[A-Za-z0-9]{1,64}$/;
const B62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function base62(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) num = (num << 8n) | BigInt(b);
  let s = "";
  while (num > 0n) {
    s = B62[Number(num % 62n)] + s;
    num /= 62n;
  }
  return s || "0";
}

/** Content-addressed short id: base62 of SHA-256 of the fragment, first 10 chars. */
export async function shortId(fragment: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fragment));
  return base62(new Uint8Array(digest)).slice(0, ID_LENGTH);
}

/**
 * Ensure a short link exists for `fragment` and return its id. Idempotent:
 * the KV write only happens for a fresh id (so re-publishing the same slides
 * costs zero KV writes).
 */
export async function ensureShortLink(kv: Pick<KVNamespace, "get" | "put">, fragment: string): Promise<string> {
  const id = await shortId(fragment);
  if ((await kv.get(id)) === null) {
    await kv.put(id, fragment);
  }
  return id;
}
