/**
 * The WebVPN edition's source for a recording. WebVPN refuses Yanhekt's media
 * servers but lets Yanhe 2.0 (aita) through, which holds the same lectures, so a
 * lecture found there plays from aita. Anything else plays through this site's
 * relay, as on the main site. The lecture is joined like Server Slides joins it.
 */
import Hls from "hls.js";
import type { SessionData } from "../../lib/api";
import type { PlaybackData } from "../../lib/streamUrls";
import { AITA } from "../../lib/webvpn/address";
import { signMediaAs } from "../../lib/webvpn/media";
import { parseAitaRecording, recordingDate, type AitaRecording } from "../../lib/webvpn/recording";
import { getYanhe2CourseSessions } from "../../lib/yanhe2Api";
import { pickYanhe2Session } from "../../lib/yanhe2Slides";
import { authStore } from "../../stores/authStore";
import type { Course } from "../useCourseList";
import { yanhe2CourseOf } from "./useServerSlides";

/** Opening a lecture waits this long for aita, then takes the relay. */
const LOOKUP_MS = 8_000;

async function findOnAita(course: Course, session: SessionData, signal: AbortSignal): Promise<AitaRecording | null> {
  const yanhe2 = authStore.yanhe2Session.value;
  const token = authStore.token.value;
  const owner = authStore.userId.value;
  if (!yanhe2 || !token || yanhe2.account !== owner || yanhe2.expiresAt <= Date.now() || !yanhe2.playSigningPhone) return null;
  const twin = await yanhe2CourseOf(course, token, yanhe2.jwt, owner, Date.now());
  if (twin.kind !== "found") return null;
  const sessions = await getYanhe2CourseSessions(yanhe2.jwt, twin.courseId);
  const lecture = sessions.kind === "ok" ? pickYanhe2Session(sessions.data, session.started_at) : null;
  if (!lecture) return null;
  const query = new URLSearchParams({ course_id: twin.courseId, sub_id: lecture.subId });
  const response = await fetch(`${AITA}/courseapi/v3/portal-home-setting/get-sub-info?${query}`, {
    headers: { Authorization: `Bearer ${yanhe2.jwt}`, Accept: "application/json" },
    cache: "no-store",
    signal,
  });
  return response.ok ? parseAitaRecording(await response.json()) : null;
}

/** `data` with aita's addresses where the lecture is there; the relay's stay as the way back. */
export async function playFromAita(data: PlaybackData, course: Course | null, session: SessionData): Promise<PlaybackData> {
  // Yanhekt's microphone file is on a server WebVPN refuses.
  const relayed: PlaybackData = { ...data, audioUrl: undefined };
  // Native HLS makes its own requests, which can carry neither signature nor referrer.
  if (!course || !Hls.isSupported()) return relayed;
  signMediaAs(() => authStore.yanhe2Session.value);
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), LOOKUP_MS);
  const late = new Promise<null>((resolve) => control.signal.addEventListener("abort", () => resolve(null), { once: true }));
  const found = await Promise.race([findOnAita(course, session, control.signal).catch(() => null), late]);
  clearTimeout(timer);
  if (!found) return relayed;

  // Some lectures carry another day's file on aita. The two dates name the
  // recording, not the timetable, so they are equal whenever the file is the same.
  const here = recordingDate(session.main_url || session.vga_url);
  const there = recordingDate(found.camera);
  if (here && there && here !== there) return { ...relayed, otherRecordingOnYanhe2: true };

  const streams = Object.fromEntries(
    Object.entries(data.streams).map(([key, stream]) => [
      key,
      { ...stream, relay_url: stream.url, url: AITA + (stream.type === "screen" ? found.screen : found.camera) },
    ]),
  );
  return { streams, audioUrl: found.mic ? AITA + found.mic : undefined };
}
