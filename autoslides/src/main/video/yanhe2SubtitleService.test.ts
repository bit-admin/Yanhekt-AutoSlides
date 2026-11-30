import { describe, expect, it, vi } from 'vitest';
import { buildDownloadFileName } from '@common/downloadNaming';

vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import type { Yanhe2CaptionSyncResult } from '@common/yanhe2CaptionSync';
import { Yanhe2SubtitleService, yanhe2SubtitleStem } from './yanhe2SubtitleService';

describe('yanhe2SubtitleStem', () => {
  it('is the stem of the same lecture\'s Yanhekt screen download', () => {
    const target = { courseId: '80101', courseTitle: '泛函分析', sessionId: '900101', sessionTitle: '第4周 星期一 第1大节' };
    // What useSessionPage queues for Download Screen, through the same builder.
    const screenDownload = buildDownloadFileName({ name: 'screen_泛函分析_第4周 星期一 第1大节', courseId: '80101', sessionId: '900101' });
    expect(yanhe2SubtitleStem(target)).toBe(screenDownload);
    expect(yanhe2SubtitleStem(target)).toBe('screen_泛函分析_第4周_星期一_第1大节__c80101s900101');
  });
});

describe('Yanhe2SubtitleService.shiftFor', () => {
  const service = (config: { yanhe2CaptionMode: 'auto' | 'offset'; yanhe2CaptionOffsetSeconds?: number }, measured: Yanhe2CaptionSyncResult) => {
    const measure = vi.fn(async () => measured);
    const subject = new Yanhe2SubtitleService({} as never, {} as never, { getConfig: () => config } as never, { measure });
    return { subject, measure };
  };
  const query = { courseId: '70101', subId: '850101' };

  it('takes Settings\' fixed delay in offset mode without measuring', async () => {
    const { subject, measure } = service({ yanhe2CaptionMode: 'offset', yanhe2CaptionOffsetSeconds: 20 }, { kind: 'ok', delay: 3 });
    expect(await subject.shiftFor('a', query)).toEqual({ kind: 'ok', shift: 20, source: 'fixed' });
    expect(measure).not.toHaveBeenCalled();
  });

  it('takes the measured delay in auto mode', async () => {
    const { subject, measure } = service({ yanhe2CaptionMode: 'auto' }, { kind: 'ok', delay: -7.5 });
    expect(await subject.shiftFor('a', query)).toEqual({ kind: 'ok', shift: -7.5, source: 'measured' });
    expect(measure).toHaveBeenCalledWith('a', query);
  });

  it('says the timing is unknown when it could not be measured, and passes refusals on', async () => {
    expect(await service({ yanhe2CaptionMode: 'auto', yanhe2CaptionOffsetSeconds: 30 }, { kind: 'unknown' }).subject.shiftFor('a', query))
      .toEqual({ kind: 'timing_unknown', fallback: 30 });
    expect(await service({ yanhe2CaptionMode: 'auto' }, { kind: 'network' }).subject.shiftFor('a', query)).toEqual({ kind: 'network' });
    expect(await service({ yanhe2CaptionMode: 'auto' }, { kind: 'no_transcript' }).subject.shiftFor('a', query)).toEqual({ kind: 'no_transcript' });
  });
});
