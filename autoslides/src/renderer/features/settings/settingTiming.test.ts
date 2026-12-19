import { beforeEach, describe, expect, it, vi } from 'vitest'

const work = vi.hoisted(() => ({
  tasks: [] as unknown[], downloads: [] as unknown[], jobs: [] as unknown[], pipelines: [] as unknown[],
}))
vi.mock('electron', () => ({ app: { getPath: () => '' } }))
vi.mock('@shared/services/taskQueueService', () => ({ TaskQueue: { get tasks() { return work.tasks } } }))
vi.mock('@shared/services/downloadService', () => ({ DownloadService: { get downloadItems() { return work.downloads } } }))
vi.mock('@shared/services/postProcessingService', () => ({ PostProcessingService: { get jobs() { return work.jobs } } }))
vi.mock('@shared/processing/manager', () => ({ slideExtractionManager: { getAll: () => work.pipelines } }))

import type { AppConfig } from '@common/types'
import { defaultConfig } from '@main/platform/config/defaults'
import { runningWorkKeepsOld } from './keptByRunningWork'
import { changedTimings, SETTING_TIMING } from './settingTiming'

const config = (change: (c: AppConfig) => void = () => {}): AppConfig => {
  const copy = JSON.parse(JSON.stringify(defaultConfig)) as AppConfig
  change(copy)
  return copy
}
const keepsOld = (change: (c: AppConfig) => void, prompts = 'p') =>
  runningWorkKeepsOld({ config: config(), prompts: 'p' }, { config: config(change), prompts })

beforeEach(() => {
  work.tasks = []
  work.downloads = []
  work.jobs = []
  work.pipelines = []
})

describe('changed settings', () => {
  it('are found at either level, each with its own timing', () => {
    expect(changedTimings(config(), config())).toEqual(new Set())
    expect(changedTimings(config(), config((c) => {
      c.taskSpeed = 4
      c.slideExtraction.pHashThreshold = 3
      c.aiFiltering.customApiKey = 'k'
    }))).toEqual(new Set(['task', 'postProcessing', 'now']))
  })

  it('have a timing for everything the config file holds', () => {
    const known = SETTING_TIMING as Record<string, unknown>
    expect(Object.keys(defaultConfig).filter((key) => !(key in known))).toEqual([])
  })
})

describe('the line after Save', () => {
  it('says nothing more when no work is running', () => {
    expect(keepsOld((c) => { c.taskSpeed = 4; c.slideExtraction.checkInterval = 1000 })).toBe(false)
  })

  it('mentions work in progress only for a setting that work took when it started', () => {
    work.tasks = [{ status: 'in_progress' }]
    expect(keepsOld((c) => { c.taskSpeed = 4 })).toBe(true)
    expect(keepsOld((c) => { c.muteMode = 'mute_all' })).toBe(false)
    expect(keepsOld((c) => { c.slideExtraction.checkInterval = 1000 })).toBe(false)
    work.pipelines = [{ isActive: true }]
    expect(keepsOld((c) => { c.slideExtraction.checkInterval = 1000 })).toBe(true)
    // Waiting tasks start later, with the new value.
    work.tasks = [{ status: 'queued' }]
    expect(keepsOld((c) => { c.taskSpeed = 4 })).toBe(false)
  })

  it('counts the prompts, and lets a corrected API key through to a running job', () => {
    work.jobs = [{ status: 'processing' }]
    expect(keepsOld(() => {}, 'another prompt')).toBe(true)
    expect(keepsOld((c) => { c.aiFiltering.customApiKey = 'k' })).toBe(false)
  })

  it('counts every unfinished screen row for Auto Extraction, which is decided when a row is added', () => {
    const change = (c: AppConfig) => { c.qtExtractor.autoRunAfterDownload = !c.qtExtractor.autoRunAfterDownload }
    work.downloads = [{ status: 'queued', videoType: 'screen' }]
    expect(keepsOld(change)).toBe(true)
    work.downloads = [{ status: 'queued', videoType: 'camera' }, { status: 'completed', videoType: 'screen' }]
    expect(keepsOld(change)).toBe(false)
  })
})
