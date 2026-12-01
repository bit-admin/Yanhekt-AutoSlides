// Command-line control of the running app: what main asks the renderer.
//
// An `autoslides` command reaches main over a local socket (`@main/cli/control`).
// Most of the answer is main's own work (lookups, file names), but two things
// only the renderer knows: whether the app is signed in once its launch-time
// sign-in has settled, and the Download panel's queue. Main sends one
// `CliControlRequest` per question and the renderer answers with a
// `CliControlResponse` of the same id; every item a command queued or asked to
// follow then reports its progress as `CliDownloadUpdate`s until it settles
// (download over, and the slide extraction after it, if any).
//
// Every payload here is plain JSON (it crosses IPC).
import type { SessionDownloadInfo } from './apiTypes';
import type { Yanhe2CalendarSession } from './yanhe2Calendar';
import type { Yanhe2ExtractionRefusal } from './yanhe2Extraction';
import type { Yanhe2SlideSaveRefusal } from './yanhe2SlideSave';
import type { OutputFolderWork } from './outputFolderWork';
import type { Yanhe2DownloadKind, Yanhe2DownloadTarget } from './yanhe2Download';
import type { Yanhe2SubtitleTarget } from './yanhe2Subtitles';

export type CliDownloadStream = 'screen' | 'camera';

/**
 * The rows the command line sees: the two streams and the mic stem, from
 * Yanhekt or Yanhe 2.0, and Yanhe 2.0 subtitles. The Developer page's media is
 * not listed, followed or changed; `clearDownloads` is the panel's button and
 * clears it like any finished row.
 */
export type CliQueueKind = CliDownloadStream | 'audio' | 'subtitles';

/** One row of the Download panel, as `autoslides downloads` lists it. */
export interface CliQueueItem extends CliDownloadUpdate {
  kind: CliQueueKind;
  /** Where the media comes from. `sessionId` / `courseId` stay Yanhekt's either way. */
  source: 'yanhekt' | 'yanhe2';
  /** The Yanhe 2.0 ids of a `yanhe2` row; null on a Yanhekt one. */
  yanhe2: { courseId: string; sessionId: string } | null;
  /** The name it is queued under; the file name is built from it (`@common/downloadNaming`). */
  name: string;
  sessionId: string;
  courseId: string | null;
  courseTitle: string;
  sessionTitle: string;
  addedAt: number;
  completedAt: number | null;
}

/**
 * Slide extraction after a screen download, as the panel's extraction strip
 * shows it. `error` and `cancelled` are final, as is `completed`; the rest
 * are still to come or running. Taken only when auto-extraction applied when
 * the row was queued (`CliExtractionPlan`).
 */
export type CliExtractionState =
  | 'pending'
  | 'extracting'
  | 'normalizing'
  | 'post_processing'
  | 'completed'
  | 'error'
  | 'cancelled';

/** The post-processing job that follows an extraction, as the panel's phase bar shows it. */
export interface CliPostProcessing {
  state: 'queued' | 'running' | 'completed' | 'failed';
  /** The running phase: duplicate removal, exclusion list, AI filtering. */
  phase: 'duplicates' | 'exclusions' | 'ai' | null;
  /** Images done in the running phase, and how many it has. */
  done: number;
  total: number;
  /** Slides each phase moved to the in-app trash so far. */
  removed: { duplicates: number; excluded: number; ai: number };
  /** Images the AI could not classify (kept as slides). */
  failed: number;
  /** The panel's Cancel on the AI phase: an LLM classifier, running phase 3, no cancel asked yet. */
  aiCancellable: boolean;
  /** A cancel of the AI phase was asked; the job stops at the next batch and still completes. */
  aiCancelRequested: boolean;
  error?: string;
}

export interface CliExtraction {
  state: CliExtractionState;
  /** 0–100 while extracting; 100 once past it. */
  progress: number;
  error?: string;
  /** The slides folder, once the extractor named it. */
  slidesDir: string | null;
  /** Null until post-processing is queued, and when it does not run. */
  postProcessing: CliPostProcessing | null;
}

/**
 * Whether a row will be extracted after its download, decided when it was
 * queued from the app's settings (`extract_after_download`,
 * `post_process_after_extraction`) and the extractor's state. `not_taken`: the
 * row was already in the panel, queued without extraction.
 */
export type CliExtractionPlan =
  | { willExtract: true; postProcess: boolean }
  | { willExtract: false; reason: 'not_screen' | 'setting_off' | 'extractor_not_ready' | 'not_taken' };

/** What a queue request answers for a row the command line follows. */
export type CliQueued = CliDownloadUpdate & { added: boolean; extractionPlan: CliExtractionPlan };

/** What `changeExtractions` did to one item. */
export interface CliExtractionChange {
  itemId: string;
  changed: boolean;
  extraction: CliExtraction | null;
}

/** What `changeDownloads` did to one item. `changed: false` leaves `state` as it was. */
export interface CliQueueChange {
  itemId: string;
  changed: boolean;
  state: CliDownloadState;
}

/** One stream of a Yanhe 2.0 recording, after main prepared it. */
export interface CliYanhe2Queue {
  account: string;
  /** aita course id. */
  courseId: string;
  /** aita session id. */
  subId: string;
  kind: Yanhe2DownloadKind;
  target: Yanhe2DownloadTarget;
  courseNumber: string;
}

/** A Yanhe 2.0 lecture's subtitles, after main prepared them and chose their delay. */
export interface CliYanhe2SubtitleQueue {
  account: string;
  /** aita course id. */
  courseId: string;
  /** aita session id. */
  subId: string;
  target: Yanhe2SubtitleTarget;
  /** Seconds the transcript's times are moved by (`Yanhe2SubtitleService.shiftFor`). */
  shift: number;
}

/**
 * A row of the Task panel. `playback` plays the screen recording in a task
 * tab and extracts its slides (Yanhekt, or Yanhe 2.0 in its own player);
 * `server_slides` saves a Yanhe 2.0 lecture's server slides instead.
 * `removed`: taken off the list in the app.
 */
export type CliTaskState = 'queued' | 'in_progress' | 'completed' | 'error' | 'removed';

export interface CliTaskUpdate {
  taskId: string;
  state: CliTaskState;
  /** 0–100, as the panel shows it. */
  progress: number;
  error?: string;
  /** The slides folder, once the task completed. */
  slidesDir: string | null;
  /** The post-processing job after it; null until queued, and when none runs. */
  postProcessing: CliPostProcessing | null;
}

export interface CliTaskItem extends CliTaskUpdate {
  kind: 'playback' | 'server_slides';
  source: 'yanhekt' | 'yanhe2';
  /** The Yanhe 2.0 ids of a `yanhe2` row. */
  yanhe2: { courseId: string; sessionId: string } | null;
  /** Yanhekt's, '' when Yanhekt has none (a Yanhe 2.0 lecture it lacks). */
  sessionId: string;
  courseId: string | null;
  courseTitle: string;
  sessionTitle: string;
  addedAt: number;
  completedAt: number | null;
}

/** What a task queue request answers for a row the command line follows. */
export type CliTaskQueued = CliTaskUpdate & { added: boolean; kind: CliTaskItem['kind'] };

/** Why a Yanhe 2.0 lecture got no task (`yanhe2SlideSave`'s refusals). */
export type CliYanhe2TaskRefusal =
  | { refused: Yanhe2SlideSaveRefusal; extraction: false }
  | { refused: Yanhe2ExtractionRefusal; extraction: true };

/** What `changeTasks` did to one task. */
export interface CliTaskChange {
  taskId: string;
  changed: boolean;
  task: CliTaskUpdate;
}

export interface CliControlMethods {
  /** Waits for the launch-time sign-in (and auto sign-in) to finish. */
  signInState: { params: Record<string, never>; result: { signedIn: boolean } };
  /** Add one stream (or the mic stem) of a resolved session to the Download panel, as its session-id row does. */
  queueDownload: {
    params: { lecture: Pick<SessionDownloadInfo, 'session' | 'course'>; stream: CliQueueKind };
    /**
     * `blocked`: the panel already holds this lecture's stream as a row the
     * command line does not see, so nothing was added and nothing is followed.
     */
    result: CliQueued | { blocked: true };
  };
  /** Waits for the launch-time Yanhe 2.0 check and renewal; main then reads the session itself. */
  yanhe2SignInState: { params: Record<string, never>; result: { settled: true } };
  /** Add one stream of a prepared Yanhe 2.0 recording to the Download panel, as its own buttons do. */
  queueYanhe2Download: {
    params: CliYanhe2Queue;
    /** `blocked`: as for `queueDownload`. */
    result: CliQueued | { blocked: true };
  };
  /** Add a prepared Yanhe 2.0 lecture's subtitles to the Download panel, as its Download Subtitles button does. */
  queueYanhe2Subtitles: {
    params: CliYanhe2SubtitleQueue;
    /** `blocked`: as for `queueDownload`. */
    result: CliQueued | { blocked: true };
  };
  /** The Download panel's recording and subtitles rows, in order. */
  listDownloads: { params: Record<string, never>; result: { items: CliQueueItem[] } };
  /** Report these items' progress until they settle, as for a queued one. Answers their state now. */
  followDownloads: { params: { itemIds: string[] }; result: CliDownloadUpdate[] };
  /**
   * The panel's per-row buttons. `cancel` stops an unfinished item (a waiting
   * one leaves the list); `retry` queues a failed one again.
   */
  changeDownloads: { params: { action: 'cancel' | 'retry'; itemIds: string[] }; result: CliQueueChange[] };
  /**
   * The extraction strip's Cancel (`cancel`: a waiting, extracting or
   * colour-reducing extraction) and the phase bar's Cancel on AI filtering
   * (`cancel_ai`), with the panel's own conditions.
   */
  changeExtractions: { params: { action: 'cancel' | 'cancel_ai'; itemIds: string[] }; result: CliExtractionChange[] };
  /** Add a resolved Yanhekt session to the Task panel, as its course page's Add to Tasks does. */
  queueTask: {
    params: { lecture: Pick<SessionDownloadInfo, 'session' | 'course'> };
    result: CliTaskQueued;
  };
  /**
   * A Yanhe 2.0 lecture as a task, as the Curriculum list's Add to Tasks does:
   * its server slides when it has some, otherwise a playback extraction.
   * `serverOnly`: the player's Save Slides (no fallback).
   */
  queueYanhe2Task: {
    params: { account: string; courseId: string; subId: string; session: Yanhe2CalendarSession; serverOnly: boolean };
    result: CliTaskQueued | CliYanhe2TaskRefusal;
  };
  /** The Task panel's rows, in order, and whether its queue is running (Start / Pause). */
  listTasks: { params: Record<string, never>; result: { items: CliTaskItem[]; running: boolean } };
  /** Report these tasks until they settle (their post-processing included). Answers their state now. */
  followTasks: { params: { taskIds: string[] }; result: CliTaskUpdate[] };
  /** The panel's Start / Pause. Answers whether the queue runs now. */
  runTasks: { params: { action: 'start' | 'pause' }; result: { running: boolean } };
  /**
   * The panel's per-row buttons: `remove` (offered unless the task is
   * running) and Cancel on AI filtering (`cancel_ai`).
   */
  changeTasks: { params: { action: 'remove' | 'cancel_ai'; taskIds: string[] }; result: CliTaskChange[] };
  /** The panel's Clear Completed: drop finished and failed tasks whose post-processing is over. */
  clearTasks: { params: Record<string, never>; result: { removed: number } };
  /** The panel's Clear Completed: drop every finished and failed row. Answers how many went. */
  clearDownloads: { params: Record<string, never>; result: { removed: number } };
  /**
   * Work still writing into the output folder (`@common/outputFolderWork`).
   * Not a command of its own: main asks before any output folder change, from
   * the Settings page or `autoslides config output_dir`.
   */
  outputFolderWork: { params: Record<string, never>; result: OutputFolderWork };
}

export type CliControlMethod = keyof CliControlMethods;

export interface CliControlRequest<M extends CliControlMethod = CliControlMethod> {
  id: number;
  method: M;
  params: CliControlMethods[M]['params'];
}

export type CliControlResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; message: string };

/** A queue item's state. `removed`: taken off the list in the app before it finished. */
export type CliDownloadState = 'queued' | 'downloading' | 'processing' | 'completed' | 'error' | 'removed';

export interface CliDownloadUpdate {
  itemId: string;
  state: CliDownloadState;
  /** 0–100, as the panel shows it (the merge is the last tenth). */
  progress: number;
  error?: string;
  /** The file a completed download wrote, as main reported it; absent until then. */
  filePath?: string;
  /** Slide extraction after the download; null when none was taken. */
  extraction: CliExtraction | null;
}

export const isFinalDownloadState = (state: CliDownloadState): boolean =>
  state === 'completed' || state === 'error' || state === 'removed';

/**
 * Whether the row's extraction is still to come or running. A row whose
 * download failed or left the list extracts nothing, whatever it says.
 */
export const isExtractionActive = (update: Pick<CliDownloadUpdate, 'state' | 'extraction'>): boolean => {
  if (update.state === 'error' || update.state === 'removed' || !update.extraction) return false;
  const { state } = update.extraction;
  return state === 'pending' || state === 'extracting' || state === 'normalizing' || state === 'post_processing';
};

/** Download over and nothing more to come from extraction: nothing will change on its own. */
export const isSettled = (update: Pick<CliDownloadUpdate, 'state' | 'extraction'>): boolean =>
  isFinalDownloadState(update.state) && !isExtractionActive(update);

const postProcessingActive = (pp: CliPostProcessing | null): boolean => pp?.state === 'queued' || pp?.state === 'running';

/** Over, and nothing more to come from its post-processing. */
export const isTaskSettled = (update: Pick<CliTaskUpdate, 'state' | 'postProcessing'>): boolean =>
  (update.state === 'completed' || update.state === 'error' || update.state === 'removed') && !postProcessingActive(update.postProcessing);
