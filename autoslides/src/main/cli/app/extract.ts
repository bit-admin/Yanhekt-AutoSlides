// `autoslides extract`: put recorded Yanhekt sessions in the app's Task panel,
// as a course page's Add to Tasks does, start it (the panel's Start) and
// follow each task until its slides are extracted and post-processed.
//
// A task plays the screen recording in a task tab at the task speed and
// extracts its slides with the built-in extractor; everything about it is the
// app's settings (task speed, parallel tasks, post-processing and its phases).
// A lecture whose slides are already extracted is skipped, as the app skips
// it (issue #45); re-extracting one moves its folder to the system trash, so
// that stays in the app, where the student is asked first.
//
// Ctrl-C in the terminal only stops waiting; what was queued keeps going.
import { collectTargets, resolveLecture, resolveStreamUrl, unresolvedItem, type Lecture, type Target } from '../downloadPlan';
import { DATA_SCHEMAS_EXTRACT } from '../dataSchemas';
import type { CommandInput, CommandResult } from '../types';
import { outputDirOf } from './download';
import {
  EXTRACT_DATA,
  EXTRACT_OPTIONS,
  extractFlags,
  finishExtractRun,
  noteQueuedTask,
  type ExtractItem,
  type ExtractRun,
} from './extractRun';
import { requireSignIn } from './signIn';
import type { AppCommand, AppCommandContext } from './types';

const baseOf = (target: Target, lecture: Lecture) => ({
  session_id: target.sessionId,
  course_id: lecture.course.id,
  course_title: lecture.course.title,
  session_title: lecture.session.title,
});

async function serve(input: CommandInput, ctx: AppCommandContext): Promise<CommandResult> {
  const flags = extractFlags(input);
  const { token } = await requireSignIn(ctx);
  const outputDir = outputDirOf(ctx);
  const { targets, skipped } = await collectTargets(input, {
    apiClient: ctx.apiClient,
    lookupToken: token,
    listToken: () => token,
    notice: ctx.term.info,
  });
  const run: ExtractRun = {
    items: skipped.map((s): ExtractItem => ({
      session_id: s.session_id,
      course_id: s.course_id,
      course_title: s.course_title,
      session_title: s.session_title,
      task_id: null,
      method: null,
      status: 'skipped',
      slides_dir: null,
      post_processing: null,
      ...(s.error ? { error: s.error } : {}),
    })),
    following: [],
  };
  const many = targets.length > 1;

  for (const [index, target] of targets.entries()) {
    if (ctx.signal.aborted) break;
    let lecture: Lecture;
    try {
      lecture = await resolveLecture(target, ctx.apiClient, token);
    } catch (error) {
      if (ctx.signal.aborted) break;
      const { stream: _stream, path: _path, status: _status, ...item } = unresolvedItem(target.sessionId, error);
      ctx.term.info(`${target.sessionId}: ${item.error?.message}`);
      run.items.push({ ...item, task_id: null, method: null, status: 'failed', slides_dir: null, post_processing: null });
      continue;
    }

    ctx.term.info(`${many ? `[${index + 1}/${targets.length}] ` : ''}${lecture.course.title} · ${lecture.session.title}`);
    const base = baseOf(target, lecture);
    const none = { task_id: null, method: null, slides_dir: null, post_processing: null } as const;

    // A task plays the screen recording.
    if (!(await resolveStreamUrl(lecture, 'screen', ctx.apiClient, token))) {
      const message = 'this session has no screen recording to extract slides from';
      ctx.term.info(message);
      run.items.push({ ...base, ...none, status: 'failed', error: { code: 'no_recording', message } });
      continue;
    }

    const [state] = await ctx.lectureOutputs.probe(outputDir, [
      { key: target.sessionId, courseId: lecture.course.id, sessionId: String(lecture.session.session_id) },
    ]);
    if (state?.slides?.extracted) {
      const { folderPath, slideCount } = state.slides;
      ctx.term.info(`Already extracted (${slideCount} slides). To extract it again, use Add to Tasks in AutoSlides, which asks first.`);
      run.items.push({ ...base, ...none, method: 'playback', status: 'skipped', slides_dir: folderPath, slide_count: slideCount });
      if (!input.json) ctx.term.out(folderPath);
      continue;
    }
    if (flags.dryRun) {
      run.items.push({ ...base, ...none, method: 'playback', status: 'planned' });
      continue;
    }

    const queued = await ctx.renderer.request('queueTask', { lecture: { session: lecture.session, course: lecture.course } });
    noteQueuedTask(run, base, queued, input, ctx);
  }

  return finishExtractRun(run, flags, outputDir, input, ctx);
}

export const appExtractCommand: AppCommand = {
  summary: 'Extract the slides of recorded sessions through the app\'s Task panel',
  args: '<session link or id…>',
  description: [
    'Add recorded Yanhekt lectures to the AutoSlides Task panel, as Add to Tasks',
    'on a course page does, press Start, and wait until each one\'s slides are',
    'extracted and post-processed. A task plays the screen recording in its own',
    'tab at the task speed; the app\'s settings apply (task speed and parallel',
    'tasks in Settings > General, config post_process_after_task).',
    'Prints each slides folder. Ctrl-C stops waiting; the tasks keep going.',
    '',
    'A lecture already extracted is skipped and its folder printed; extracting',
    'it again is done in AutoSlides, which asks first. To have the C++ extractor',
    'run on a downloaded video instead, use download with config',
    'extract_after_download (and --wait-extraction).',
    '',
    'Give one or more session ids or session links, or "-" to read them from',
    'stdin. To add every recorded session of a course, use --course.',
  ],
  examples: [
    'extract 850101',
    'extract https://www.yanhekt.cn/session/850101 --json',
    'extract --course 70101',
    'extract --course 70101 --dry-run',
    'extract --course 70101 --no-start',
  ],
  options: [
    { long: 'course', value: 'course', description: 'Every recorded session of this course (id or link)' },
    EXTRACT_OPTIONS.dryRun,
    EXTRACT_OPTIONS.noWait,
    EXTRACT_OPTIONS.noStart,
  ],
  positionals: { min: 0, max: Infinity },
  data: EXTRACT_DATA,
  dataSchema: DATA_SCHEMAS_EXTRACT,
  serve,
};
