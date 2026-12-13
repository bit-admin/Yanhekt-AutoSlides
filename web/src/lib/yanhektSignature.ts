/**
 * Yanhekt request and media signatures. They are sent to yanhekt, so they must
 * stay byte-identical to the AutoSlides desktop app's
 * (autoslides/src/shared/crypto.ts): drift group `yanhektCrypto`
 * (scripts/check-drift.mjs). Golden vectors in yanhekt.test.ts.
 */
import { createHash } from "node:crypto";

export const VIDEO_MAGIC = "1138b69dfef641d9d7ba49137d2d4875";

export const md5 = (s: string): string => createHash("md5").update(s, "utf8").digest("hex");

/** Constant client signature; the literal "undefined" suffix is mandatory. */
export function getClientSignature(): string {
  return md5(VIDEO_MAGIC + "_v1_undefined");
}

/** Insert MD5(MAGIC+"_100") as a path segment before the filename. */
export function encryptVideoUrl(url: string): string {
  const urlList = url.split("/");
  urlList.splice(-1, 0, md5(VIDEO_MAGIC + "_100"));
  return urlList.join("/");
}

/** Fresh per-request video signature. */
export function getVideoSignature(): { timestamp: string; signature: string } {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  return { timestamp, signature: md5(VIDEO_MAGIC + "_v1_" + timestamp) };
}

/** Append the anti-hotlink query to an already-encrypted URL. */
export function addSignatureToUrl(url: string, videoToken: string, timestamp: string, signature: string): string {
  return `${url}?Xvideo_Token=${videoToken}&Xclient_Timestamp=${timestamp}&Xclient_Signature=${signature}&Xclient_Version=v1&Platform=yhkt_user`;
}

/** Encrypt + sign a recorded media URL in one step (fresh signature each call). */
export function signMediaUrl(rawUrl: string, videoToken: string): string {
  const { timestamp, signature } = getVideoSignature();
  return addSignatureToUrl(encryptVideoUrl(rawUrl), videoToken, timestamp, signature);
}
