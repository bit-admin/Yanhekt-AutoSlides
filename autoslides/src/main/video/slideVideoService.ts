/**
 * Slide video: render a lecture's slides folder (+ `timeline.json`) and its
 * audio into one small MP4 with the bundled FFmpeg. The plan (what is shown
 * when, chapters, arguments) is `@common/slideVideo`; this file does the IO.
 *
 * Output goes beside the slides folder as `<folder>.mp4`, written to a hidden
 * partial file first and renamed over the target once FFmpeg finished and the
 * length checks out, so a failed or cancelled run never leaves a broken video
 * and an earlier video is only replaced by a good one.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { FFmpegService } from '@main/infra/ffmpegService';
import { sharpService } from '@main/infra/sharpService';
import { createLogger } from '@main/infra/logger';
import {
  lastFfmpegTime,
  parseFfmpegProbe,
  planSlideVideo,
  slideVideoCanvas,
  slideVideoConcatList,
  slideVideoFfmpegArgs,
  slideVideoFileName,
  slideVideoMetadata,
  slideVideoOrigin,
  slideVideoSegments,
  sortSlideImages,
  SLIDE_VIDEO_MAX_PARALLEL,
  type SlideVideoOptions,
  type SlideVideoProbe,
} from '@common/slideVideo';
import type { SlideTimeline } from '@common/sidecars';

const log = createLogger('SlideVideo');

export interface SlideVideoProgress {
  phase: 'preparing' | 'encoding' | 'finishing';
  /** 0–100. */
  percent: number;
}

export interface SlideVideoJob {
  slidesFolder: string;
  timeline: SlideTimeline;
  /** Audio file (screen recording or mic `.aac`), already chosen and checked by the caller. */
  audioPath: string | null;
  options: SlideVideoOptions;
  /** x264 threads, set when several videos are made at once; null lets x264 choose. */
  encoderThreads?: number | null;
}

export interface SlideVideoResult {
  outputPath: string;
  durationSeconds: number;
  chapters: number;
}

export class SlideVideoCancelledError extends Error {
  constructor() {
    super('Slide video cancelled');
    this.name = 'SlideVideoCancelledError';
  }
}

let tempCounter = 0;

/** One video being made: its current FFmpeg and whether Cancel was pressed. */
interface SlideVideoRun {
  child: ChildProcessWithoutNullStreams | null;
  cancelRequested: boolean;
}

/** PNG width/height from the IHDR chunk; other formats through sharp. */
async function readImageSize(filePath: string): Promise<{ width: number; height: number } | null> {
  try {
    const handle = await fs.promises.open(filePath, 'r');
    try {
      const head = Buffer.alloc(24);
      await handle.read(head, 0, 24, 0);
      if (head.readUInt32BE(0) === 0x89504e47 && head.toString('ascii', 12, 16) === 'IHDR') {
        return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
      }
    } finally {
      await handle.close();
    }
    return await sharpService.getImageDimensions(await fs.promises.readFile(filePath));
  } catch {
    return null;
  }
}

/** A solid black RGB PNG, written here so FFmpeg needs no generator device. */
export function blackPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  // Each row: filter byte 0, then zeros.
  const pixels = zlib.deflateSync(Buffer.alloc((width * 3 + 1) * height));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Makes slide videos, several at once when the queue asks (each its own
 * FFmpeg, up to `SLIDE_VIDEO_MAX_PARALLEL`). Cancel stops all of them.
 */
export class SlideVideoService {
  private readonly runs = new Set<SlideVideoRun>();
  /** Folders being made now: two runs must never write the same video. */
  private readonly folders = new Set<string>();

  constructor(private ffmpegService: FFmpegService) {}

  isActive(): boolean {
    return this.runs.size > 0;
  }

  cancel(): boolean {
    if (this.runs.size === 0) return false;
    for (const run of this.runs) {
      run.cancelRequested = true;
      try {
        run.child?.kill('SIGKILL');
      } catch {
        // already gone
      }
    }
    return true;
  }

  async make(job: SlideVideoJob, onProgress: (progress: SlideVideoProgress) => void): Promise<SlideVideoResult> {
    const folder = path.resolve(job.slidesFolder);
    if (this.runs.size >= SLIDE_VIDEO_MAX_PARALLEL) throw new Error('Too many slide videos are being made at once');
    if (this.folders.has(folder)) throw new Error('This slide video is already being made');
    const run: SlideVideoRun = { child: null, cancelRequested: false };
    this.runs.add(run);
    this.folders.add(folder);

    const outputPath = path.join(path.dirname(folder), slideVideoFileName(path.basename(folder)));
    const tempId = ++tempCounter;
    const partialPath = path.join(path.dirname(outputPath), `.${path.basename(outputPath, '.mp4')}.${process.pid}-${tempId}.partial.mp4`);
    const workDir = path.join(app.getPath('temp'), 'AutoSlides', `slide-video-${process.pid}-${tempId}`);

    try {
      const ffmpeg = this.ffmpegService.getFfmpegPath();
      if (!ffmpeg) throw new Error('FFmpeg is not available');
      onProgress({ phase: 'preparing', percent: 0 });

      // --- what to show, and when ---------------------------------------------
      const pages = sortSlideImages(await fs.promises.readdir(folder));
      const present = new Set(pages);
      const segments = slideVideoSegments(job.timeline, (file) => present.has(file));
      if (!segments.some((segment) => segment.file)) {
        throw new Error('No slide on the timeline is still in the folder');
      }

      // --- audio sets the length -----------------------------------------------
      let endSeconds: number | null = null;
      if (job.audioPath) {
        const probe = await this.probeAudio(run, ffmpeg, job.audioPath);
        if (!probe.hasAudio) throw new Error(`No audio track in ${path.basename(job.audioPath)}`);
        endSeconds = probe.durationSeconds;
      }
      if (endSeconds == null) {
        const duration = job.timeline.source?.duration;
        if (typeof duration === 'number' && duration > 0) endSeconds = duration;
      }
      const plan = planSlideVideo({
        segments,
        origin: slideVideoOrigin(job.timeline),
        endSeconds,
        pages,
        repeatSeconds: job.options.repeatSeconds,
      });
      if (!plan.entries.length) throw new Error('Nothing to encode');
      this.checkCancelled(run);

      // --- canvas: the most common slide size ----------------------------------
      const sizes = await Promise.all(
        [...new Set(segments.map((segment) => segment.file).filter((file): file is string => !!file))]
          .map((file) => readImageSize(path.join(folder, file))),
      );
      const canvas = slideVideoCanvas(
        sizes.filter((size): size is { width: number; height: number } => !!size),
        job.options.resolution,
      );

      // --- inputs for FFmpeg ----------------------------------------------------
      await fs.promises.mkdir(workDir, { recursive: true });
      const needsBlack = plan.entries.some((entry) => !segments[entry.segment].file);
      const blackPath = path.join(workDir, 'black.png');
      if (needsBlack) await fs.promises.writeFile(blackPath, blackPng(canvas.width, canvas.height));
      const concatPath = path.join(workDir, 'slides.ffconcat');
      const metadataPath = path.join(workDir, 'metadata.txt');
      await fs.promises.writeFile(concatPath, slideVideoConcatList(plan.entries, (index) => {
        const file = segments[index].file;
        return file ? path.join(folder, file) : blackPath;
      }));
      const title = path.basename(folder).replace(/^slides_/, '');
      await fs.promises.writeFile(metadataPath, slideVideoMetadata(title, plan.chapters));
      this.checkCancelled(run);

      // --- encode -----------------------------------------------------------------
      const args = slideVideoFfmpegArgs({
        concatPath,
        audioPath: job.audioPath,
        metadataPath,
        outputPath: partialPath,
        width: canvas.width,
        height: canvas.height,
        durationSeconds: plan.durationSeconds,
        options: job.options,
        encoderThreads: job.encoderThreads,
      });
      log.info('Making slide video', outputPath, `${canvas.width}x${canvas.height}`, `${plan.entries.length} frames`);
      onProgress({ phase: 'encoding', percent: 0 });
      await this.run(run, ffmpeg, args, (seconds) => {
        onProgress({ phase: 'encoding', percent: Math.min(99, Math.floor((seconds / plan.durationSeconds) * 100)) });
      });
      this.checkCancelled(run);

      // --- check, then publish ------------------------------------------------------
      onProgress({ phase: 'finishing', percent: 99 });
      const made = parseFfmpegProbe(await this.probe(run, ffmpeg, partialPath));
      const tolerance = Math.max(2, plan.durationSeconds * 0.02);
      if (made.durationSeconds == null || Math.abs(made.durationSeconds - plan.durationSeconds) > tolerance) {
        throw new Error(
          `Video length check failed (expected ${plan.durationSeconds.toFixed(1)} s, got ${made.durationSeconds?.toFixed(1) ?? 'none'})`,
        );
      }
      if (process.platform === 'win32' && fs.existsSync(outputPath)) await fs.promises.unlink(outputPath);
      await fs.promises.rename(partialPath, outputPath);
      onProgress({ phase: 'finishing', percent: 100 });
      return { outputPath, durationSeconds: plan.durationSeconds, chapters: plan.chapters.length };
    } catch (error) {
      if (run.cancelRequested) throw new SlideVideoCancelledError();
      throw error;
    } finally {
      await fs.promises.rm(partialPath, { force: true }).catch(() => undefined);
      await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
      this.runs.delete(run);
      this.folders.delete(folder);
    }
  }

  private checkCancelled(run: SlideVideoRun): void {
    if (run.cancelRequested) throw new SlideVideoCancelledError();
  }

  /** `ffmpeg -i` prints the container header; no ffprobe needed. */
  private async probe(run: SlideVideoRun, ffmpeg: string, filePath: string): Promise<string> {
    return (await this.run(run, ffmpeg, ['-hide_banner', '-nostdin', '-i', filePath], undefined, true)).stderr;
  }

  /**
   * Audio length. A raw `.aac` (ADTS, the classroom mic) has no index, so its
   * header length is only an estimate from the bitrate; read it through
   * instead (stream copy, no decoding).
   */
  private async probeAudio(run: SlideVideoRun, ffmpeg: string, filePath: string): Promise<SlideVideoProbe> {
    const header = parseFfmpegProbe(await this.probe(run, ffmpeg, filePath));
    if (!header.hasAudio || path.extname(filePath).toLowerCase() !== '.aac') return header;
    const scan = await this.run(run, ffmpeg, ['-hide_banner', '-nostdin', '-i', filePath, '-map', '0:a:0', '-c', 'copy', '-f', 'null', '-']);
    return { hasAudio: true, durationSeconds: lastFfmpegTime(scan.stderr) ?? header.durationSeconds };
  }

  private run(
    run: SlideVideoRun,
    executable: string,
    args: string[],
    onTime?: (seconds: number) => void,
    allowFailure = false,
  ): Promise<{ stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(executable, args, { windowsHide: true });
      run.child = child;
      // Cancel pressed while no FFmpeg was running: stop this one at once.
      if (run.cancelRequested) child.kill('SIGKILL');
      let stderr = '';
      child.stdout.resume();
      child.stderr.on('data', (data: Buffer) => {
        const chunk = data.toString();
        // Keep the header (probe) and the tail (errors); the middle is progress lines.
        stderr = stderr.length < 64_000 ? stderr + chunk : stderr.slice(0, 32_000) + stderr.slice(-16_000) + chunk;
        if (onTime) {
          const seconds = lastFfmpegTime(chunk);
          if (seconds != null) onTime(seconds);
        }
      });
      child.on('error', (error) => {
        run.child = null;
        reject(run.cancelRequested ? new SlideVideoCancelledError() : error);
      });
      child.on('close', (code, signal) => {
        run.child = null;
        if (run.cancelRequested) {
          reject(new SlideVideoCancelledError());
        } else if (code === 0 || allowFailure) {
          resolve({ stderr });
        } else {
          reject(new Error(`ffmpeg exited with code ${code ?? 'null'} signal ${signal ?? 'null'}: ${stderr.slice(-2000)}`));
        }
      });
    });
  }
}
