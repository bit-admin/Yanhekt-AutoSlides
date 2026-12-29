import type { MainAuthService } from '@main/platform/authService';
import type { Yanhe2Service } from '@main/platform/yanhe2/yanhe2Service';
import type { Yanhe2TwinResolver } from '@main/platform/yanhe2/yanhe2TwinResolver';
import type { PinSyncService } from '@main/platform/pins/pinSyncService';
import type { PlaylistService } from '@main/platform/playlists/playlistService';
import type { EnrolledCoursesService } from '@main/platform/enrolled/enrolledCoursesService';
import type { ApiClient } from '@main/platform/apiClient';
import type { ApiCredentialService } from '@main/platform/apiCredential';
import type { DevApiConsole } from '@main/platform/devApiConsole';
import type { DevSsoLab } from '@main/platform/devSso/devSsoLab';
import type { ConfigService } from '@main/platform/configService';
import type { IntranetMappingService } from '@main/platform/intranetMappingService';
import type { VideoProxyService } from '@main/video/videoProxyService';
import type { ThumbnailService } from '@main/video/thumbnailService';
import type { Yanhe2SubtitleService } from '@main/video/yanhe2SubtitleService';
import type { Yanhe2DownloadService } from '@main/video/yanhe2DownloadService';
import type { Yanhe2CaptionSyncService } from '@main/video/yanhe2CaptionSyncService';
import type { M3u8DownloadService } from '@main/video/m3u8DownloadService';
import type { AudioDownloadService } from '@main/video/audioDownloadService';
import type { PowerManagementService } from '@main/platform/powerManagementService';
import type { AIPromptsService } from '@main/ai/aiPromptsService';
import type { AIFilteringService } from '@main/ai/aiFilteringService';
import type { LLMApiService } from '@main/ai/llmApiService';
import type { UpdateDownloadService } from '@main/download/updateDownloadService';
import type { WindowsAutoUpdater } from '@main/download/windowsAutoUpdater';
import type { MacSparkleUpdater } from '@main/download/macSparkleUpdater';
import type { QtExtractorService } from '@main/extraction/qtExtractorService';
import type { ExtractorHelperService } from '@main/extraction/extractorHelper/extractorHelperService';
import type { AutoCropModelService } from '@main/ai/autoCropModelService';
import type { MlClassifierModelService } from '@main/ai/mlClassifierModelService';
import type { SlideVideoService } from '@main/video/slideVideoService';
import type { WindowManager } from '@main/platform/windowManager';
import type { TrayService } from '@main/platform/trayService';
import type { PdfService } from '@main/export/pdfService';
import type { SlideExtractionService } from '@main/extraction/slideExtractionService';
import type { SlideMetadataService } from '@main/extraction/slideMetadataService';
import type { DriveService } from '@main/extraction/driveService';
import type { LectureOutputs } from '@main/extraction/lectureOutputs';
import type { SlideTimelineService } from '@main/extraction/slideTimelineService';
import type { Yanhe2SlideImportService } from '@main/extraction/yanhe2SlideImportService';
import type { CacheManagementService } from '@main/platform/cacheManagementService';
import type { YanhektCatalogStore } from '@main/platform/yanhektCatalog';
import type { ShareService } from '@main/platform/shareService';
import type { ObsidianNotesService } from '@main/export/obsidianNotesService';
import type { NotionNotesService } from '@main/export/notionNotesService';
import type { AgentService } from '@main/platform/agent/agentService';
import type { CliInstallService } from '@main/platform/cliInstall/cliInstallService';
import type { CliControlServer, RendererBridge } from '@main/cli';
import type { DeepLinkRouter } from '@main/platform/deepLinkRouter';
import type { LocalLecturePosterService } from '@main/video/localLecturePosterService';

import type { LocalCourseIndex } from '@main/platform/courseIndex/courseIndex';
import type { CourseLookup } from '@main/platform/courseIndex/courseLookup';
import type { CourseIndexUpdater } from '@main/platform/courseIndex/courseIndexUpdater';

export interface IpcServices {
  authService: MainAuthService;
  yanhe2Service: Yanhe2Service;
  yanhe2TwinResolver: Yanhe2TwinResolver;
  /** Pinned courses: the only writer of the stored list, and its sync with both sites. */
  pinSyncService: PinSyncService;
  playlistService: PlaylistService;
  /** The Recorded page's enrolled courses, every term: the only writer of the stored list. */
  enrolledCoursesService: EnrolledCoursesService;
  apiClient: ApiClient;
  /** The app's credential for its own API; IPC reads only whether the account is blocked. */
  apiCredential: Pick<ApiCredentialService, 'isAccountBlocked' | 'onAccountBlockedChange'>;
  /** Developer → API: hand-built Yanhekt requests (developer mode only). */
  devApiConsole: DevApiConsole;
  /** Developer → SSO: the campus sign-in run step by step (developer mode only). */
  devSsoLab: DevSsoLab;
  /** The course index on this computer, the lookups over it and the online Index, and its updater. */
  courseIndex: LocalCourseIndex;
  courseLookup: CourseLookup;
  courseIndexUpdater: CourseIndexUpdater;
  configService: ConfigService;
  intranetMappingService: IntranetMappingService;
  videoProxyService: VideoProxyService;
  thumbnailService: ThumbnailService;
  localLecturePosterService: LocalLecturePosterService;
  m3u8DownloadService: M3u8DownloadService;
  audioDownloadService: AudioDownloadService;
  powerManagementService: PowerManagementService;
  aiPromptsService: AIPromptsService;
  aiFilteringService: AIFilteringService;
  llmApiService: LLMApiService;
  updateDownloadService: UpdateDownloadService;
  windowsAutoUpdater: WindowsAutoUpdater;
  macSparkleUpdater: MacSparkleUpdater;
  qtExtractorService: QtExtractorService;
  extractorHelperService: ExtractorHelperService;
  autoCropModelService: AutoCropModelService;
  mlClassifierModelService: MlClassifierModelService;
  slideVideoService: SlideVideoService;
  windowManager: WindowManager;
  pdfService: PdfService;
  slideExtractionService: SlideExtractionService;
  slideMetadataService: SlideMetadataService;
  slideTimelineService: SlideTimelineService;
  yanhe2SlideImportService: Yanhe2SlideImportService;
  yanhe2SubtitleService: Yanhe2SubtitleService;
  yanhe2DownloadService: Yanhe2DownloadService;
  yanhe2CaptionSyncService: Yanhe2CaptionSyncService;
  cacheManagementService: CacheManagementService;
  /** Developer-mode Yanhekt catalog file in the log folder. */
  yanhektCatalogStore: YanhektCatalogStore;
  shareService: ShareService;
  /** Drive uploads and share records (metadata.json version 2). */
  driveService: DriveService;
  /** What a lecture already has in the output folder (issue #45). */
  lectureOutputs: LectureOutputs;
  obsidianNotesService: ObsidianNotesService;
  notionNotesService: NotionNotesService;
  cliInstallService: CliInstallService;
  /** The AI tab: the user's own AI agent, run without a terminal. */
  agentService: AgentService;
  /** `autoslides` commands: the socket, and the renderer's side of them. */
  cliControlServer: CliControlServer;
  cliControlBridge: RendererBridge;
  /** Close to tray (Windows and Linux). */
  trayService: TrayService;
  /** `autoslides://` links waiting for the renderer. */
  deepLinkRouter: DeepLinkRouter;
}
