import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, type EffectScope } from 'vue'

// The store subscribes to window when it loads, so the target exists first.
const h = vi.hoisted(() => {
  const target = new EventTarget() as EventTarget & { electronAPI?: unknown }
  ;(globalThis as Record<string, unknown>).window = target
  return {
    openAuto: vi.fn(),
    append: vi.fn(async () => ({ ok: true, data: undefined })),
    close: vi.fn(async () => undefined),
    config: {} as Record<string, unknown>,
  }
})

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }))
vi.mock('@shared/services/configStore', () => ({ configStore: h.config }))

import { closeTab, openPlaybackTab, tabStore } from '@features/course/tabStore'
import type { Course } from '@features/course/useCourseList'
import { rightPanelStore, setRightPanelTab } from '@shared/services/rightPanelStore'
import { useWatchNotes } from './useWatchNotes'
import { activeEntry } from './watchNotesStore'

const LIVE = 'slides_泛函分析_第4周_星期一_第4大节__c80101s900101l760101'
const RECORDED = 'slides_泛函分析_第4周_星期一_第4大节__c80101s900101'
const PNG = 'data:image/png;base64,iVBORw0KGgo='

let scope: EffectScope
let seq = 0

/** A Yanhe 2.0 tab: its record carries no Yanhekt ids, only aita's. */
function page(origin: 'manual' | 'task' = 'manual') {
  const key = `yanhe2:${++seq}`
  const opened = openPlaybackTab({
    mode: 'live', course: { id: key, title: '' } as unknown as Course, streamId: key, sessionId: key, title: '泛函分析', origin,
  })
  if (!opened.ok) throw new Error(opened.reason)
  const state = reactive({ running: false, busy: false, task: false, folder: LIVE as string | null })
  const instance = `live_${seq}`
  const notes = scope.run(() => useWatchNotes({
    tabId: () => opened.tab.id,
    instanceId: () => instance,
    slidesFolderName: () => state.folder,
    isExtracting: () => state.running,
    isPostProcessing: () => state.busy,
    isTask: () => state.task,
  }))!
  const settle = async () => { await nextTick(); await new Promise((resolve) => setTimeout(resolve, 0)) }
  return {
    state, notes, settle, tabId: opened.tab.id,
    async switchTo(on: boolean) { state.running = on; await settle() },
    slide: (title: string) => window.dispatchEvent(new CustomEvent('slideExtracted', {
      detail: { slide: { title, dataUrl: PNG }, instanceId: instance, mode: 'live' },
    })),
  }
}
const items = () => activeEntry.value?.items.map((item) => item.pngFilename) ?? []
const appended = () => h.append.mock.calls.map((call) => (call as unknown[])[2])

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(h.config, {
    maxManualTabs: 5, watchNotesEnabled: true, watchNotesProvider: 'obsidian',
    obsidianAutoCreateNote: true, obsidianVaultPath: '/vault', autoPostProcessingLive: true,
  })
  h.openAuto.mockResolvedValue({ ok: true, data: { notePath: '/vault/n.md', displayPath: 'n.md', vaultPath: '/vault', vaultName: 'vault' } })
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    obsidianNotes: { openAuto: h.openAuto, append: h.append, close: h.close },
  }
  setRightPanelTab('task')
  scope = effectScope()
})
afterEach(async () => {
  scope.stop()
  for (const tab of [...tabStore.state.tabs]) closeTab(tab.id)
  await nextTick()
})

describe('useWatchNotes', () => {
  it('names the note after the extraction folder and shows the Notes tab', async () => {
    const p = page()
    await p.switchTo(true)
    expect(h.openAuto).toHaveBeenCalledWith(p.tabId, 'c80101s900101 · 泛函分析 · 第4周 星期一 第4大节', LIVE)
    expect(rightPanelStore.currentTab).toBe('notes')
  })

  it('names a class Yanhekt is not broadcasting without a session id', async () => {
    const p = page()
    p.state.folder = 'slides_泛函分析_第4周_星期一_第4大节_直播__c80101'
    await p.switchTo(true)
    expect(h.openAuto.mock.lastCall?.[1]).toBe('c80101 · 泛函分析 第4周 星期一 第4大节 直播')
  })

  it('sends only the slides a pass kept', async () => {
    const p = page()
    await p.switchTo(true)
    p.slide('Slide_1')
    p.slide('Slide_2')
    expect(items()).toEqual([])
    p.notes.onPassCompleted({ kept: ['Slide_1.png'], removed: ['Slide_2.png'] })
    await p.settle()
    expect(items()).toEqual(['Slide_1.png'])
    await vi.waitFor(() => expect(appended()).toEqual(['Slide_1.png']))
  })

  it('sends each slide at once with post-processing while watching off', async () => {
    h.config.autoPostProcessingLive = false
    const p = page()
    await p.switchTo(true)
    p.slide('Slide_1')
    expect(items()).toEqual(['Slide_1.png'])
  })

  it('lets a pass in flight finish after a stop, then drops the rest', async () => {
    const p = page()
    await p.switchTo(true)
    p.slide('Slide_1')
    p.slide('Slide_2')
    p.state.busy = true
    await p.switchTo(false)
    p.notes.onPassCompleted({ kept: ['Slide_1.png'], removed: [] })
    p.state.busy = false
    await p.settle()
    p.notes.onPassCompleted({ kept: ['Slide_1.png', 'Slide_2.png'], removed: [] })
    expect(items()).toEqual(['Slide_1.png'])
  })

  it('keeps the slides of a run started again before that pass finished', async () => {
    const p = page()
    await p.switchTo(true)
    p.state.busy = true
    await p.switchTo(false)
    await p.switchTo(true)
    p.slide('Slide_2')
    p.state.busy = false
    await p.settle()
    p.notes.onPassCompleted({ kept: ['Slide_2.png'], removed: [] })
    expect(items()).toEqual(['Slide_2.png'])
  })

  it('keeps the chosen note when the live class becomes its recording, under the current name', async () => {
    const p = page()
    await p.switchTo(true)
    await p.switchTo(false)
    p.state.folder = RECORDED
    await p.switchTo(true)
    expect(h.openAuto).toHaveBeenCalledTimes(1)
    expect(activeEntry.value).toMatchObject({ slidesFolderName: RECORDED, status: 'ready', target: { notePath: '/vault/n.md' } })
  })

  it('takes nothing from a task, in its own tab or in one the student watched in', async () => {
    const own = page('task')
    await own.switchTo(true)
    expect(activeEntry.value).toBeNull()

    h.config.autoPostProcessingLive = false
    const p = page()
    await p.switchTo(true)
    await p.switchTo(false)
    p.state.task = true
    await p.switchTo(true)
    p.slide('Slide_1')
    expect(items()).toEqual([])
    await p.switchTo(false)
    p.state.task = false
    await p.switchTo(true)
    p.slide('Slide_2')
    expect(items()).toEqual(['Slide_2.png'])
  })

  it('does nothing while watch notes are off', async () => {
    h.config.watchNotesEnabled = false
    const p = page()
    await p.switchTo(true)
    expect(activeEntry.value).toBeNull()
    expect(rightPanelStore.currentTab).toBe('task')
  })
})
