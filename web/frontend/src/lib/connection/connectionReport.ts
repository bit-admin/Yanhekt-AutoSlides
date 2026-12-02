/**
 * What the Connection page says about this visit: where the viewer entered
 * Cloudflare (from `/cdn-cgi/trace`), where this Worker runs (compiled in from wrangler `placement.region`) and the path a
 * recording takes from Beijing back to the viewer.
 *
 * Pure: every sentence comes back as an i18n key plus params, so the page
 * decides the wording and these rules stay testable.
 */
import { COLO_CITY, COLO_COUNTRY, NEAR_COLOS } from "./colos";
import type { StampedPlacement } from "./placement";

export type Tone = "ok" | "warn" | "muted";

/** One sentence: an i18n key under `connection.` and its params. */
export interface Phrase {
  key: string;
  params?: Record<string, string>;
}

export interface Verdict extends Phrase {
  tone: Tone;
}

/** `/cdn-cgi/trace` is `key=value` lines. */
export function parseTrace(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of String(text).split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  return out;
}

/** `http/2` → `HTTP/2`. */
export function prettyHttp(value: string | undefined): string {
  return value ? value.replace(/^http\//i, "HTTP/") : "";
}

/** The city a colo code names, or the code itself when unknown. */
export function coloCity(colo: string): string {
  return COLO_CITY[colo] || colo;
}

/** Placement as compiled in, checked: null when it is not usable. */
export function normalizePlacement(raw: unknown): StampedPlacement | null {
  const j = raw as Partial<StampedPlacement> | null | undefined;
  if (!j || !j.origin || typeof j.origin.host !== "string" || !j.closest || typeof j.closest.colo !== "string") {
    return null;
  }
  const pinned = j.pinned !== false && typeof j.region === "string" && !!j.region;
  return {
    pinned,
    region: pinned ? (j.region as string) : null,
    colo: pinned && typeof j.colo === "string" ? j.colo.toUpperCase() : null,
    city: pinned && typeof j.city === "string" ? j.city : null,
    closestToOrigin: pinned && !!j.closestToOrigin,
    closest: { region: j.closest.region || "", colo: j.closest.colo.toUpperCase(), city: j.closest.city || "" },
    origin: { host: j.origin.host, address: j.origin.address || "", where: j.origin.where || "" },
  };
}

/** City the Worker is pinned to, or "" when not pinned or not a city this page knows. */
export function pinCityOf(place: StampedPlacement | null): string {
  if (!place?.pinned || !place.colo) return "";
  return place.city || coloCity(place.colo);
}

/** The Cloudflare city closest to the recording origin. */
export function closestCityOf(place: StampedPlacement | null): string {
  if (!place) return "Hong Kong";
  return place.closest.city || coloCity(place.closest.colo);
}

/** Why the Worker runs where it does. */
export function placementNote(place: StampedPlacement | null): Phrase {
  if (!place) return { key: "placement.unknown" };
  const closest = closestCityOf(place);
  if (!place.pinned) return { key: "placement.unpinned" };
  if (!place.colo) return { key: "placement.pinnedUnnamed", params: { region: place.region ?? "", closest } };
  const pin = pinCityOf(place);
  if (place.closestToOrigin) return { key: "placement.pinnedClosest", params: { pin } };
  return { key: "placement.pinnedOther", params: { pin, closest } };
}

/**
 * The path a recording takes: Beijing → where the Worker runs → the edge city
 * the viewer reached → the viewer. `country` is the viewer's country as the
 * page names it; `host` is this site's host, for the proxy-rule advice.
 */
export function pathVerdict(
  loc: string,
  colo: string,
  place: StampedPlacement | null,
  names: { country: string; host: string },
): Verdict {
  const city = coloCity(colo);
  const near = NEAR_COLOS.has(colo);
  const pin = pinCityOf(place);
  const closest = closestCityOf(place);
  const base = { country: names.country, city };

  if (!colo) {
    if (place?.pinned && pin) return { tone: "muted", key: "path.unknownEdgePinned", params: { pin } };
    if (place && !place.pinned) return { tone: "muted", key: "path.unknownEdgeUnpinned" };
    return { tone: "muted", key: "path.unknownEdge" };
  }
  if (loc === "CN" && COLO_COUNTRY[colo] === "CN") {
    return { tone: "ok", key: "path.impossible", params: { city } };
  }
  if (!place || (place.pinned && !place.colo)) {
    return { tone: "muted", key: "path.unknownWorker", params: base };
  }
  if (!place.pinned) {
    if (colo === place.closest.colo) return { tone: "ok", key: "path.unpinnedShortest", params: base };
    if (near) return { tone: "ok", key: "path.unpinnedNear", params: { ...base, closest } };
    return { tone: "warn", key: "path.unpinnedFar", params: { ...base, closest, host: names.host } };
  }
  if (colo === place.colo) {
    return { tone: "ok", key: place.closestToOrigin ? "path.atWorkerShortest" : "path.atWorker", params: base };
  }
  if (near) return { tone: "ok", key: "path.pinnedNear", params: { ...base, pin } };
  return { tone: "warn", key: "path.pinnedFar", params: { ...base, pin, host: names.host } };
}

/** The Worker row: where it runs and whether that is pinned. */
export type WorkerRow =
  | { kind: "unavailable" }
  | { kind: "sameAsEdge" }
  | { kind: "edge"; label: string }
  | { kind: "pinnedRegion"; region: string }
  | { kind: "pinned"; label: string; region: string };

export function workerRow(place: StampedPlacement | null, colo: string): WorkerRow {
  if (!place) return { kind: "unavailable" };
  if (!place.pinned) return colo ? { kind: "edge", label: `${coloCity(colo)} (${colo})` } : { kind: "sameAsEdge" };
  if (!place.colo) return { kind: "pinnedRegion", region: place.region ?? "" };
  return { kind: "pinned", label: `${pinCityOf(place)} (${place.colo})`, region: place.region ?? "" };
}
