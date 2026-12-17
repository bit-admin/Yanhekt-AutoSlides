/**
 * Extracting slides from a Yanhe 2.0 lecture: a recording, in the player
 * (watch mode) or as a task, or a live class, in the player only. The video is
 * aita's screen stream; the slides go into the `slides_*` folder of the same
 * lecture on Yanhekt, exactly where a Yanhekt extraction of it (or, for a
 * recording, Save Slides) would put them, and `metadata.json` holds that
 * lecture's fields plus the registrar's number (`kcwybm`). What Yanhekt does
 * not have drops out, as everywhere else (owner ruling 2026-10-21).
 */
import type { SlideMetadataSource } from './sidecars/metadata';
import type { Yanhe2SubtitleTarget } from './yanhe2Subtitles';

export interface Yanhe2ExtractionQuery {
  /** aita course id. */
  courseId: string;
  /** aita session id (`sub_id`). */
  subId: string;
  /** The class is being watched live: it is filed under Yanhekt's broadcast of it, not its recording. */
  live?: boolean;
}

/** The Yanhekt lecture the slides are filed under (ids '' where Yanhekt has none). */
export interface Yanhe2ExtractionTarget extends Yanhe2SubtitleTarget {
  /** Live only: the Yanhekt broadcast id. Absent for a recording, and for a live class Yanhekt is not broadcasting. */
  liveId?: string;
}

export type Yanhe2ExtractionRefusal = 'signed_out' | 'network' | 'failed';

export type Yanhe2ExtractionPrepared =
  | { kind: 'ok'; target: Yanhe2ExtractionTarget; /** For `metadata.json`. */ source: SlideMetadataSource }
  | { kind: Yanhe2ExtractionRefusal };
