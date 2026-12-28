/** What aita says about one lecture's recording. Pure: the lookup is `composables/video/webvpnRecording.ts`. */
export interface AitaRecording {
  /** Paths on aita. */
  camera: string;
  screen: string;
  mic: string | null;
}

const aitaPath = (value: unknown): string => {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.hostname === "aita.yanhekt.cn" && url.pathname.startsWith("/play/") ? url.pathname : "";
  } catch {
    return "";
  }
};

const rowsOf = (value: unknown): Record<string, unknown>[] =>
  value && typeof value === "object" ? Object.values(value).filter((row) => row && typeof row === "object") : [];

/**
 * `get-sub-info`'s recording: the camera (`type` 3, whatever its key) and the
 * microphone. The screen's HLS is not listed; it sits beside the camera's.
 */
export function parseAitaRecording(body: unknown): AitaRecording | null {
  const data = (body as { code?: unknown; data?: { video_list?: unknown; audio_list?: unknown } } | null)?.data;
  const camera = aitaPath(rowsOf(data?.video_list).find((row) => String(row.type) === "3")?.preview_url);
  if (!/\/Video1\/Video1\.m3u8$/.test(camera)) return null;
  const mic = aitaPath(rowsOf(data?.audio_list)[0]?.url);
  return { camera, screen: camera.replace(/Video1\/Video1\.m3u8$/, "VGA/VGA.m3u8"), mic: mic || null };
}

/** The recording date both servers put in the path, or null when there is none. */
export function recordingDate(path: string | undefined): string | null {
  const found = /\/(20\d\d)\/(\d\d)\/(\d\d)\//.exec((path ?? "").replace(/\\\//g, "/"));
  return found ? `${found[1]}-${found[2]}-${found[3]}` : null;
}
