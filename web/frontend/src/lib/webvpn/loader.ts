/**
 * The edition's hls.js loader, for every stream: aita through WebVPN, live
 * streams directly, and this site's `/hls/` relay. hls.js's own uses XHR, which
 * cannot name a referrer.
 */
import type { HlsConfig, Loader, LoaderCallbacks, LoaderConfiguration, LoaderContext, LoaderStats } from "hls.js";
import { AITA } from "./address";
import { fetchDirect } from "./direct";
import { fetchAitaMedia, fetchRelay, WEBVPN_SIGNED_OUT } from "./media";

/** Now and then WebVPN never answers a request, or stops halfway; asking again works. */
const AITA_ANSWER_MS = 10_000;
const AITA_SILENCE_MS = 8_000;
const RELAY_ANSWER_MS = 30_000;

export type MediaRoute = "aita" | "live" | "relay";

export function mediaRoute(url: string): MediaRoute {
  if (url.startsWith(`${AITA}/`)) return "aita";
  return /^https:\/\/clive\d+\.yanhekt\.cn\//.test(url) ? "live" : "relay";
}

let misses = 0;
let onFailing: (() => void) | null = null;

/**
 * Called once when aita stops answering: a file that is not there, or two
 * failures in a row. The player then moves to the relay at once; hls.js alone
 * would retry for over a minute first.
 */
export function onAitaFailing(callback: (() => void) | null): void {
  misses = 0;
  onFailing = callback;
}

function missed(status: number): void {
  // Signed out of WebVPN: the relay is behind it too.
  if (status === WEBVPN_SIGNED_OUT) return;
  misses++;
  if (misses < 2 && status !== 404) return;
  const callback = onFailing;
  onFailing = null;
  // After hls.js has been told about this failure.
  if (callback) setTimeout(callback, 0);
}

const newStats = (): LoaderStats => ({
  aborted: false, loaded: 0, retry: 0, total: 0, chunkCount: 0, bwEstimate: 0,
  loading: { start: 0, first: 0, end: 0 },
  parsing: { start: 0, end: 0 },
  buffering: { start: 0, first: 0, end: 0 },
});

export class EditionLoader implements Loader<LoaderContext> {
  context: LoaderContext | null = null;
  stats: LoaderStats = newStats();
  private callbacks: LoaderCallbacks<LoaderContext> | null = null;
  private control = new AbortController();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private settled = false;

  // hls.js passes its config to every loader it makes.
  constructor(_config: HlsConfig) {}

  load(context: LoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<LoaderContext>): void {
    this.context = context;
    this.callbacks = callbacks;
    this.stats.loading.start = performance.now();
    void this.run(context, config, mediaRoute(context.url));
  }

  private async run(context: LoaderContext, config: LoaderConfiguration, route: MediaRoute): Promise<void> {
    const { stats } = this;
    const { maxTimeToFirstByteMs, maxLoadTimeMs } = config.loadPolicy;
    // Playlists have no first-byte limit (Infinity), which setTimeout would take as 0.
    this.limit(route === "aita" ? AITA_ANSWER_MS : Math.min(maxTimeToFirstByteMs || RELAY_ANSWER_MS, RELAY_ANSWER_MS), route);
    try {
      const response = await this.request(context, route);
      stats.loading.first = performance.now();
      this.limit(route === "aita" ? AITA_SILENCE_MS : maxLoadTimeMs, route);
      if (!response.ok) {
        this.fail(response.status, `HTTP ${response.status}`, route);
        return;
      }
      const body = await this.read(response, route);
      if (!this.settle()) return;
      stats.loading.end = performance.now();
      stats.loaded = stats.total = body.byteLength;
      if (route === "aita") misses = 0;
      const data = context.responseType === "arraybuffer" ? body.buffer : new TextDecoder().decode(body);
      // The address asked for, not the signed one: a playlist's segments are resolved against it.
      this.callbacks?.onSuccess({ url: context.url, data, code: response.status }, stats, context, null);
    } catch (error) {
      this.fail(0, error instanceof Error ? error.message : String(error), route);
    }
  }

  private request(context: LoaderContext, route: MediaRoute): Promise<Response> {
    const { signal } = this.control;
    if (route === "aita") return fetchAitaMedia(context.url, { signal });
    if (route === "live") return fetchDirect(context.url, signal);
    return fetchRelay(context.url, { signal, headers: context.headers });
  }

  private async read(response: Response, route: MediaRoute): Promise<Uint8Array<ArrayBuffer>> {
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
      if (route === "aita" && !this.settled) this.limit(AITA_SILENCE_MS, route);
    }
    const body = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      body.set(part, at);
      at += part.length;
    }
    return body;
  }

  /** (Re)start the clock on what is being waited for. */
  private limit(ms: number, route: MediaRoute): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const { callbacks, context } = this;
      if (!this.settle()) return;
      this.control.abort();
      if (route === "aita") missed(0);
      if (context) callbacks?.onTimeout(this.stats, context, null);
    }, ms);
  }

  private fail(status: number, text: string, route: MediaRoute): void {
    const { callbacks, context } = this;
    if (!this.settle()) return;
    if (route === "aita") missed(status);
    if (context) callbacks?.onError({ code: status, text }, context, null, this.stats);
  }

  /** Whoever comes first ends the load. */
  private settle(): boolean {
    if (this.settled) return false;
    this.settled = true;
    clearTimeout(this.timer);
    return true;
  }

  private stop(): boolean {
    if (!this.settle()) return false;
    this.stats.aborted = true;
    this.control.abort();
    return true;
  }

  abort(): void {
    if (this.stop() && this.context) this.callbacks?.onAbort?.(this.stats, this.context, null);
  }

  /**
   * Silent. hls.js destroys the loader before it passes an error on, and an
   * `onAbort` here would replace that error, so hls.js would retry for ever.
   */
  destroy(): void {
    this.callbacks = null;
    this.stop();
    this.context = null;
  }

  getCacheAge(): number | null {
    return null;
  }

  getResponseHeader(): string | null {
    return null;
  }
}
