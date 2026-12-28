/**
 * Auto Crop's worker inside WebVPN. Its script is 10 MB, so it is a file of its
 * own, fetched when Auto Crop is first used. It is shipped as .txt, which WebVPN
 * passes through untouched (`vite.webvpn.config.ts`), and started from a Blob
 * holding a Blob: WebVPN rewrites the script in a plain one.
 */
import scriptUrl from "../../workers/autoCrop.worker?worker&url";

/** One try. The file is 3.5 MB compressed, and WebVPN may leave a request unanswered. */
const TRY_MS = 60_000;

let script: Promise<Blob> | null = null;

async function download(again: boolean): Promise<Blob> {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), TRY_MS);
  try {
    // The second try goes past the browser's cache, which may hold a wrong answer.
    const response = await fetch(scriptUrl, { signal: control.signal, cache: again ? "reload" : "default" });
    if (!response.ok) throw new Error(`Auto Crop's script: HTTP ${response.status}`);
    const code = await response.text();
    // Just after a deploy, or signed out of WebVPN, a page comes with status 200.
    if (/^\s*</.test(code)) throw new Error("A page came instead of Auto Crop's script");
    return new Blob([code]);
  } finally {
    clearTimeout(timer);
  }
}

/** Rejects when the script cannot be had; the next call asks again. */
export async function startCropWorker(): Promise<Worker> {
  script ??= download(false).catch(() => download(true));
  const asked = script;
  try {
    const url = URL.createObjectURL(new Blob([await asked], { type: "text/javascript" }));
    return new Worker(url);
  } catch (error) {
    if (script === asked) script = null;
    throw error;
  }
}
