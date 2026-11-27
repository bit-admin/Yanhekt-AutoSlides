import { Sealer } from "./resumeSeal";

/**
 * "Keep me signed in": the school username and password, sealed by this
 * Worker for the browser to hold. The browser cannot read it; only a Worker
 * with the same SSO_RESUME_KEY can open it, and rotating that secret revokes
 * every remembered sign-in at once. Its own derived key keeps it from being
 * swapped with a resume token or device keepsake.
 *
 * /api/login opens it, through openRememberedSignIn, when the SPA renews a
 * dead Yanhekt token or Yanhe 2.0 session.
 */
const PREFIX = "rs1.";
export const REMEMBERED_SIGN_IN_TTL_SECONDS = 30 * 24 * 60 * 60;

function rememberedSealer(secret: string | undefined) {
  return Sealer.from(secret && `remembered-sign-in-v1:${secret}`);
}

interface RememberedSignIn {
  username: string;
  password: string;
}

/** Undefined without a secret: the deployment cannot remember anything. */
export async function sealRememberedSignIn(secret: string | undefined, username: string, password: string): Promise<string | undefined> {
  const sealer = await rememberedSealer(secret);
  if (!sealer || !username || !password) return undefined;
  const data: RememberedSignIn = { username, password };
  return PREFIX + (await sealer.seal(data, REMEMBERED_SIGN_IN_TTL_SECONDS));
}

export async function openRememberedSignIn(secret: string | undefined, blob: string): Promise<RememberedSignIn | null> {
  if (!blob.startsWith(PREFIX)) return null;
  const sealer = await rememberedSealer(secret);
  const data = await sealer?.open<RememberedSignIn>(blob.slice(PREFIX.length));
  return data && typeof data.username === "string" && typeof data.password === "string" && data.username && data.password
    ? { username: data.username, password: data.password }
    : null;
}
