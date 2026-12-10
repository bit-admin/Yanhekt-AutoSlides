import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import {
  SLIDE_ARCHIVE_MANIFEST,
  SlideArchiveError,
  buildSlideArchive,
  parseSlideArchive,
  slideArchiveFileName,
  type SlideData,
} from './slideArchive'
import type { SlideRecord } from './slideStore'

const bytes = (...values: number[]) => new Uint8Array(values).buffer as ArrayBuffer

function sample(): SlideData {
  const active: SlideRecord = {
    id: '课程A_第1讲/slide_001.png',
    folder: '课程A_第1讲',
    filename: 'slide_001.png',
    blob: bytes(1, 2, 3),
    originalBlob: bytes(9, 9, 9, 9),
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
    aiDecision: 'slide',
    isCropped: true,
    cropRect: { x: 1, y: 2, width: 3, height: 4 } as SlideRecord['cropRect'],
    croppedAt: '2026-11-02T00:00:00.000Z',
  }
  const trashed: SlideRecord = {
    id: '课程A_第1讲/slide_002.png',
    folder: '课程A_第1讲',
    filename: 'slide_002.png',
    blob: bytes(4, 5),
    status: 'trashed',
    createdAt: '2026-11-01T00:00:01.000Z',
  }
  return {
    folders: [{ name: '课程A_第1讲', metadata: null, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }],
    slides: [active, trashed],
    trash: [{
      id: 't1',
      filename: 'slide_002.png',
      originalPath: trashed.id,
      originalParentFolder: trashed.folder,
      trashPath: trashed.id,
      reason: 'duplicate',
      trashedAt: '2026-11-03T00:00:00.000Z',
    }],
  }
}

describe('slide archive', () => {
  it('round-trips slides, originals, folders and trash', () => {
    const data = sample()
    const parsed = parseSlideArchive(buildSlideArchive(data))
    expect(parsed.unreadable).toBe(0)
    expect(parsed.folders).toEqual(data.folders)
    expect(parsed.trash).toEqual(data.trash)
    expect(parsed.slides).toHaveLength(2)
    const [a, b] = parsed.slides
    expect(new Uint8Array(a.blob)).toEqual(new Uint8Array([1, 2, 3]))
    expect(new Uint8Array(a.originalBlob!)).toEqual(new Uint8Array([9, 9, 9, 9]))
    expect(a).toMatchObject({ id: data.slides[0].id, aiDecision: 'slide', isCropped: true, croppedAt: '2026-11-02T00:00:00.000Z' })
    expect(a.cropRect).toEqual({ x: 1, y: 2, width: 3, height: 4 })
    expect(b.status).toBe('trashed')
    expect(b.originalBlob).toBeUndefined()
  })

  it('writes the manifest first and slide bytes as readable entries', () => {
    const files = unzipSync(buildSlideArchive(sample()))
    expect(Object.keys(files)[0]).toBe(SLIDE_ARCHIVE_MANIFEST)
    expect(files['slides/课程A_第1讲/slide_001.png']).toEqual(new Uint8Array([1, 2, 3]))
    expect(files['originals/课程A_第1讲/slide_001.png']).toEqual(new Uint8Array([9, 9, 9, 9]))
  })

  it('keeps entry names safe and unique', () => {
    const data = sample()
    data.slides = [
      { ...data.slides[0], folder: '../x', filename: 'a/b.png', id: '../x/a/b.png', originalBlob: undefined },
      { ...data.slides[0], folder: '.._x', filename: 'a_b.png', id: '.._x/a_b.png', originalBlob: undefined },
    ]
    const names = Object.keys(unzipSync(buildSlideArchive(data)))
    expect(names).toEqual([SLIDE_ARCHIVE_MANIFEST, 'slides/.._x/a_b.png', 'slides/.._x/a_b.png~2'])
  })

  it('refuses to export nothing', () => {
    expect(() => buildSlideArchive({ folders: [], slides: [], trash: [] })).toThrow(SlideArchiveError)
  })

  it('rejects files that are not an export, or from a newer version', () => {
    const code = (fn: () => unknown) => {
      try {
        fn()
      } catch (e) {
        return (e as SlideArchiveError).code
      }
      return null
    }
    expect(code(() => parseSlideArchive(new Uint8Array([1, 2, 3])))).toBe('invalid')
    expect(code(() => parseSlideArchive(zipSync({ 'x.txt': strToU8('hi') })))).toBe('invalid')
    expect(code(() => parseSlideArchive(zipSync({ [SLIDE_ARCHIVE_MANIFEST]: strToU8('{"format":"other","v":1}') })))).toBe('invalid')
    expect(code(() => parseSlideArchive(zipSync({ [SLIDE_ARCHIVE_MANIFEST]: strToU8('{"format":"autoslides-slides","v":2}') })))).toBe('unsupportedVersion')
    expect(code(() => parseSlideArchive(zipSync({ [SLIDE_ARCHIVE_MANIFEST]: strToU8('{"format":"autoslides-slides","v":1,"slides":[]}') })))).toBe('empty')
  })

  it('skips bad records, adds missing folders, and drops trash entries without a trashed slide', () => {
    const manifest = {
      format: 'autoslides-slides',
      v: 1,
      folders: [],
      slides: [
        { folder: 'F', filename: 'ok.png', status: 'active', file: 'slides/F/ok.png', junk: 'ignored' },
        { folder: 'F', filename: 'missing.png', status: 'active', file: 'slides/F/missing.png' },
        { folder: 'F', filename: 'bad.png', status: 'weird', file: 'slides/F/ok.png' },
      ],
      trash: [{ id: 't', filename: 'ok.png', originalPath: 'F/ok.png', originalParentFolder: 'F', trashPath: 'F/ok.png', reason: 'manual', trashedAt: 'x' }],
    }
    const parsed = parseSlideArchive(zipSync({
      [SLIDE_ARCHIVE_MANIFEST]: strToU8(JSON.stringify(manifest)),
      'slides/F/ok.png': new Uint8Array([7]),
    }))
    expect(parsed.unreadable).toBe(2)
    expect(parsed.slides.map((s) => s.id)).toEqual(['F/ok.png'])
    expect(parsed.slides[0]).not.toHaveProperty('junk')
    expect(parsed.folders.map((f) => f.name)).toEqual(['F'])
    expect(parsed.trash).toEqual([])
  })

  it('names the file by local date', () => {
    expect(slideArchiveFileName(new Date(2026, 11, 6, 23, 0))).toBe('autoslides-slides-2026-12-06.asbak')
  })
})
