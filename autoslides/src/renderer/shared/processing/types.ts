/**
 * Slide Extraction Pipeline — Shared Types
 *
 * Mirrors the shape of `postProcessing/types.ts`:
 *   - Input describes the run parameters.
 *   - Adapter describes the callbacks the caller wants to receive.
 *   - Handle is the live object the caller drives during a run.
 */

export type SlideExtractionMode = 'live' | 'recorded';
export type SlideSourceMode = 'video' | 'pushed';
export type VerificationState = 'none' | 'verifying';

/** What an extraction runs with, fixed when it starts (`stepSettings.readExtractionSettings`). */
export interface ExtractionSettings {
  /** At 1x; a faster video is checked more often. */
  checkInterval: number;
  enableDoubleVerification: boolean;
  verificationCount: number;
  ssimThreshold: number;
  enableDownsampling: boolean;
  downsampleWidth: number;
  downsampleHeight: number;
  /** Write indexed (128-colour) PNGs. */
  reducePngColors: boolean;
}

export interface ExtractedSlide {
  id: string;
  title: string;
  timestamp: string;
  imageData: ImageData;
  dataUrl: string;
  aiDecision?: 'slide' | 'not_slide' | 'may_be_slide_edit' | null;
}

export interface SlideExtractionStatus {
  isRunning: boolean;
  slideCount: number;
  verificationState: VerificationState;
  currentVerification: number;
  playbackRate: number;
  currentCheckInterval: number;
  baseCheckInterval: number;
  isBuffering: boolean;
  isPausedDueToBuffering: boolean;
}

export interface CourseInfo {
  courseName?: string;
  sessionTitle?: string;
  mode?: SlideExtractionMode;
}

export interface SlideExtractionInput {
  mode: SlideExtractionMode;
  instanceId?: string;
  sourceMode?: SlideSourceMode;
  outputPath: string | null;
  courseInfo?: CourseInfo;
  initialPlaybackRate?: number;
  /** Used for the whole run; settings saved meanwhile apply to the next one. */
  settings: ExtractionSettings;
  /**
   * Direct accessor for the `<video>` element to capture from (sourceMode
   * `video` only). Preferred over the global-DOM selector lookup so that
   * concurrent playback tabs each bind to their OWN element and never fall back
   * to another tab's `<video>`. When omitted (e.g. pushed-frame/web-capture, or
   * dual-stream playback where there is no single element), the pipeline falls
   * back to the instance-scoped selector lookup. The provider is read live on
   * every capture tick, so it tolerates same-element stream switches.
   */
  videoElementProvider?: () => HTMLVideoElement | null;
}

export interface SlideExtractionAdapter {
  signal?: AbortSignal;
  onSlideExtracted?: (slide: ExtractedSlide) => void;
  onSlidesCleared?: () => void;
  onStatusChanged?: (status: SlideExtractionStatus) => void;
  onError?: (error: unknown) => void;
  onStopped?: (slides: ExtractedSlide[]) => Promise<void> | void;
}

export interface SlideExtractionHandle {
  readonly instanceId: string;
  readonly mode: SlideExtractionMode;
  /** Ends capturing at once; the last frame may still finish (see `settled`). */
  stop(): void;
  /** Resolves once a stopped run has finished its last slide and `onStopped`. */
  settled(): Promise<void>;
  pushFrame(imageData: ImageData): Promise<void>;
  setPlaybackRate(rate: number): void;
  pauseForBuffering(): void;
  resumeAfterBuffering(): void;
  isPausedForBuffering(): boolean;
  getStatus(): SlideExtractionStatus;
  getExtractedSlides(): ExtractedSlide[];
  clearSlides(): void;
  getOutputPath(): string | null;
  destroy(): void;
}
