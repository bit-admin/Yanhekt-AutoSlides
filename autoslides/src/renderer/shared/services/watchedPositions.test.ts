import { describe, expect, it, vi } from 'vitest'
import { noteWatchedPosition, watchedPositionSince } from './watchedPositions'

describe('watchedPositions', () => {
  it('answers a report for that account and session, newer than the list', () => {
    const listedAt = Date.now()
    noteWatchedPosition('tok', '850101', 300)
    expect(watchedPositionSince('tok', '850101', listedAt)).toBe(300)
    expect(watchedPositionSince('other', '850101', listedAt)).toBeUndefined()
    expect(watchedPositionSince('tok', '850102', listedAt)).toBeUndefined()
  })

  it('leaves a list fetched well after the report to speak for itself', () => {
    vi.useFakeTimers()
    noteWatchedPosition('tok', '850103', 300)
    vi.advanceTimersByTime(6 * 60 * 1000)
    expect(watchedPositionSince('tok', '850103', Date.now())).toBeUndefined()
    vi.useRealTimers()
  })
})
