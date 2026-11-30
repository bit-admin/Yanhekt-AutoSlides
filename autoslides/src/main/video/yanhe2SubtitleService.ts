/**
 * Writes a Yanhe 2.0 recording's transcript into the output folder as a
 * SubRip file, beside where the same lecture's Yanhekt screen download goes
 * and with that download's stem: `screen_<course>_<session>__c<id>s<id>.srt`.
 * A player opening the `.mp4` of that name loads it without being told.
 *
 * Like saved slides, it is filed under the Yanhekt lecture as far as Yanhekt
 * has it: a session or course it lacks drops out of the name (no `s<id>`, or
 * no id block and Yanhe 2.0's titles), and the file is written anyway.
 *
 * The times are the transcript's own plus `shift`, the delay the player's
 * captions use for this lecture (measured, or the fixed one from Settings).
 * `shiftFor` is that choice, made once here for the Download Subtitles buttons
 * and `autoslides yanhe2 download --stream subtitles` alike.
 */
import * as fs from 'fs/promises';
import { ensureWritableOutputDir } from '@main/infra/outputDir';
import * as path from 'path';
import { buildDownloadFileName } from '@common/downloadNaming';
import { lectureLabel } from '@common/lectureNaming';
import { transcriptToSrt } from '@common/yanhe2Transcript';
import { YANHE2_CAPTION_OFFSET_DEFAULT } from '@common/types';
import type {
  Yanhe2SubtitlePrepared,
  Yanhe2SubtitleResult,
  Yanhe2SubtitleShift,
  Yanhe2SubtitleTarget,
} from '@common/yanhe2Subtitles';
import { createLogger } from '@main/infra/logger';
import { ensureCopyrightNotice } from '@main/infra/copyrightNoticeFile';
import { expandTilde } from '@main/infra/pathUtils';
import type { ConfigService } from '@main/platform/configService';
import type { Yanhe2Service } from '@main/platform/yanhe2/yanhe2Service';
import type { Yanhe2TwinResolver } from '@main/platform/yanhe2/yanhe2TwinResolver';
import type { Yanhe2CaptionSyncService } from './yanhe2CaptionSyncService';

const log = createLogger('Yanhe2Subtitles');

/** Byte order mark: without it some Windows players read a Chinese `.srt` in the system code page. */
const UTF8_BOM = '﻿';
/** Captions are never held back or brought forward by more than the setting allows. */
const MAX_SHIFT_SECONDS = 600;

function subIdOf(query: unknown): string {
  const subId = (query as { subId?: unknown } | null)?.subId;
  return typeof subId === 'string' ? subId : '';
}

/** The stem the Yanhekt screen download of that lecture is saved under. */
export function yanhe2SubtitleStem(target: Yanhe2SubtitleTarget): string {
  return buildDownloadFileName({
    name: `screen_${lectureLabel(target.courseTitle, target.sessionTitle)}`,
    courseId: target.courseId,
    sessionId: target.sessionId,
  });
}

export class Yanhe2SubtitleService {
  constructor(
    private readonly yanhe2Service: Yanhe2Service,
    private readonly twinResolver: Yanhe2TwinResolver,
    private readonly configService: ConfigService,
    private readonly captionSync: Pick<Yanhe2CaptionSyncService, 'measure'>,
  ) {}

  /**
   * The delay the subtitles take: Settings' fixed one in `offset` caption
   * mode, otherwise this lecture's measured one (kept once measured; the first
   * measurement reads minutes of the recording's audio). A lecture that cannot
   * be measured answers with the fixed one as `fallback`, for a download anyway.
   */
  async shiftFor(account: string, query: unknown): Promise<Yanhe2SubtitleShift> {
    const config = this.configService.getConfig();
    const fixed = config.yanhe2CaptionOffsetSeconds ?? YANHE2_CAPTION_OFFSET_DEFAULT;
    if (config.yanhe2CaptionMode === 'offset') return { kind: 'ok', shift: fixed, source: 'fixed' };
    const measured = await this.captionSync.measure(account, query);
    if (measured.kind === 'ok') return { kind: 'ok', shift: measured.delay, source: 'measured' };
    if (measured.kind === 'unknown') return { kind: 'timing_unknown', fallback: fixed };
    return { kind: measured.kind };
  }

  /** Check the session has a transcript and find the Yanhekt lecture. Writes nothing. */
  async prepare(account: string, query: unknown): Promise<Yanhe2SubtitlePrepared> {
    const transcript = await this.yanhe2Service.getTranscript(account, subIdOf(query));
    if (transcript.kind !== 'ok') return { kind: transcript.kind };
    if (transcript.data.length === 0) return { kind: 'no_transcript' };
    const twin = await this.twinResolver.find(account, query);
    return twin.kind === 'ok' ? { kind: 'ok', target: twin.data.target } : twin;
  }

  async save(account: string, query: unknown, shift: unknown): Promise<Yanhe2SubtitleResult> {
    const seconds = typeof shift === 'number' && Number.isFinite(shift)
      ? Math.max(-MAX_SHIFT_SECONDS, Math.min(MAX_SHIFT_SECONDS, shift))
      : 0;
    const transcript = await this.yanhe2Service.getTranscript(account, subIdOf(query));
    if (transcript.kind !== 'ok') return { kind: transcript.kind };
    const srt = transcriptToSrt(transcript.data, seconds);
    if (!srt) return { kind: 'no_transcript' };
    const twin = await this.twinResolver.find(account, query);
    if (twin.kind !== 'ok') return twin;

    const outputDir = expandTilde(this.configService.getConfig().outputDirectory);
    const filePath = path.join(outputDir, `${yanhe2SubtitleStem(twin.data.target)}.srt`);
    const partPath = `${filePath}.part`;
    try {
      await ensureWritableOutputDir(outputDir);
      void ensureCopyrightNotice(outputDir);
      // Whole or not at all, like the other downloads.
      await fs.writeFile(partPath, UTF8_BOM + srt, 'utf8');
      await fs.rename(partPath, filePath);
      return { kind: 'ok', filePath };
    } catch (error) {
      await fs.rm(partPath, { force: true }).catch(() => { /* best effort */ });
      log.error('Yanhe 2.0 subtitles were not written:', error);
      return { kind: 'failed' };
    }
  }
}
