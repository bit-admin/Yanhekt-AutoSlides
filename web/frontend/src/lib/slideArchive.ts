// Slides DB file: every slide in the browser's slide store, in one file that
// Settings → Data Control exports and imports. A plain stored ZIP (renamed
// `.asbak`, so browsers don't unpack it on download):
//
//   autoslides-slides.json        manifest (below), first entry
//   slides/<folder>/<filename>    a slide's PNG bytes
//   originals/<folder>/<filename> its uncropped original, when it has one
//
// Pure: no IndexedDB here (slideStore reads and writes the records).

import { unzipSync, zipSync, type Zippable } from 'fflate'
import type { FolderRecord, SlideRecord, TrashEntry } from './slideStore'

export const SLIDE_ARCHIVE_FORMAT = 'autoslides-slides'
export const SLIDE_ARCHIVE_VERSION = 1
export const SLIDE_ARCHIVE_MANIFEST = 'autoslides-slides.json'
export const SLIDE_ARCHIVE_EXTENSION = '.asbak'

/** A slide record without its bytes, plus where they are in the archive. */
export type SlideArchiveEntry = Omit<SlideRecord, 'blob' | 'originalBlob'> & {
  file: string
  originalFile?: string
}

export interface SlideArchiveManifest {
  format: typeof SLIDE_ARCHIVE_FORMAT
  v: typeof SLIDE_ARCHIVE_VERSION
  exportedAt: string
  folders: FolderRecord[]
  slides: SlideArchiveEntry[]
  trash: TrashEntry[]
}

export interface SlideData {
  folders: FolderRecord[]
  slides: SlideRecord[]
  trash: TrashEntry[]
}

export type SlideArchiveErrorCode = 'invalid' | 'unsupportedVersion' | 'empty'

export class SlideArchiveError extends Error {
  constructor(readonly code: SlideArchiveErrorCode, message: string) {
    super(message)
    this.name = 'SlideArchiveError'
  }
}

/** One path segment, safe in a ZIP entry name. */
function segment(value: string): string {
  const cleaned = value.replace(/[/\\\u0000-\u001f]/g, '_')
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? '_' : cleaned
}

function uniquePath(base: string, used: Set<string>): string {
  let path = base
  for (let n = 2; used.has(path); n += 1) path = `${base}~${n}`
  used.add(path)
  return path
}

/** Build the file. Throws `empty` when there are no slides. */
export function buildSlideArchive(data: SlideData, now = new Date()): Uint8Array {
  if (data.slides.length === 0) throw new SlideArchiveError('empty', 'No slides to export')

  const files: Zippable = {}
  const used = new Set<string>([SLIDE_ARCHIVE_MANIFEST])
  const entries: SlideArchiveEntry[] = []

  for (const record of data.slides) {
    const { blob, originalBlob, ...meta } = record
    const name = `${segment(record.folder)}/${segment(record.filename)}`
    const file = uniquePath(`slides/${name}`, used)
    files[file] = [new Uint8Array(blob), { level: 0 }]
    const entry: SlideArchiveEntry = { ...meta, file }
    if (originalBlob && originalBlob.byteLength > 0) {
      entry.originalFile = uniquePath(`originals/${name}`, used)
      files[entry.originalFile] = [new Uint8Array(originalBlob), { level: 0 }]
    }
    entries.push(entry)
  }

  const manifest: SlideArchiveManifest = {
    format: SLIDE_ARCHIVE_FORMAT,
    v: SLIDE_ARCHIVE_VERSION,
    exportedAt: now.toISOString(),
    folders: data.folders,
    slides: entries,
    trash: data.trash,
  }
  // Manifest first: object key order is the entry order.
  return zipSync({
    [SLIDE_ARCHIVE_MANIFEST]: [new TextEncoder().encode(JSON.stringify(manifest)), { level: 6 }],
    ...files,
  })
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const optString = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function readSlide(raw: unknown, files: Record<string, Uint8Array>): SlideRecord | null {
  if (!isObject(raw)) return null
  const { folder, filename, status, file } = raw
  if (typeof folder !== 'string' || typeof filename !== 'string' || folder === '' || filename === '') return null
  if (status !== 'active' && status !== 'trashed') return null
  if (typeof file !== 'string') return null
  const bytes = files[file]
  if (!bytes || bytes.byteLength === 0) return null

  const record: SlideRecord = {
    id: `${folder}/${filename}`,
    folder,
    filename,
    blob: toBuffer(bytes),
    status,
    createdAt: optString(raw.createdAt) ?? new Date().toISOString(),
  }
  const original = typeof raw.originalFile === 'string' ? files[raw.originalFile] : undefined
  if (original && original.byteLength > 0) record.originalBlob = toBuffer(original)
  if (raw.aiDecision === 'slide' || raw.aiDecision === 'not_slide' || raw.aiDecision === 'may_be_slide_edit') {
    record.aiDecision = raw.aiDecision
  }
  if (raw.isCropped === true) record.isCropped = true
  if (raw.isAutoCropped === true) record.isAutoCropped = true
  if (isObject(raw.cropRect)) record.cropRect = raw.cropRect as unknown as SlideRecord['cropRect']
  const croppedAt = optString(raw.croppedAt)
  if (croppedAt) record.croppedAt = croppedAt
  return record
}

function readFolder(raw: unknown): FolderRecord | null {
  if (!isObject(raw) || typeof raw.name !== 'string' || raw.name === '') return null
  const now = new Date().toISOString()
  return {
    name: raw.name,
    metadata: isObject(raw.metadata) ? (raw.metadata as unknown as FolderRecord['metadata']) : null,
    createdAt: optString(raw.createdAt) ?? now,
    updatedAt: optString(raw.updatedAt) ?? now,
  }
}

const TRASH_REASONS = new Set(['duplicate', 'exclusion', 'ai_filtered', 'ai_filtered_edit', 'manual'])

function readTrash(raw: unknown): TrashEntry | null {
  if (!isObject(raw)) return null
  const { id, filename, originalPath, originalParentFolder, trashPath, reason, trashedAt } = raw
  if (
    typeof id !== 'string' || typeof filename !== 'string' || typeof originalPath !== 'string' ||
    typeof originalParentFolder !== 'string' || typeof trashPath !== 'string' ||
    typeof reason !== 'string' || !TRASH_REASONS.has(reason) || typeof trashedAt !== 'string'
  ) {
    return null
  }
  const entry: TrashEntry = {
    id, filename, originalPath, originalParentFolder, trashPath,
    reason: reason as TrashEntry['reason'],
    trashedAt,
  }
  const details = optString(raw.reasonDetails)
  if (details !== undefined) entry.reasonDetails = details
  return entry
}

export interface ParsedSlideArchive extends SlideData {
  /** Slides in the manifest that could not be read (bad record or missing bytes). */
  unreadable: number
}

/**
 * Read a file built by `buildSlideArchive` (or the same layout re-zipped).
 * Every record is checked and rebuilt from known fields only; a folder is
 * added for any slide whose folder the manifest lacks.
 */
export function parseSlideArchive(bytes: Uint8Array): ParsedSlideArchive {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new SlideArchiveError('invalid', 'Not a Slides DB file')
  }
  const manifestBytes = files[SLIDE_ARCHIVE_MANIFEST]
  if (!manifestBytes) throw new SlideArchiveError('invalid', 'Not a Slides DB file')

  let manifest: unknown
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes))
  } catch {
    throw new SlideArchiveError('invalid', 'Not a Slides DB file')
  }
  if (!isObject(manifest) || manifest.format !== SLIDE_ARCHIVE_FORMAT) {
    throw new SlideArchiveError('invalid', 'Not a Slides DB file')
  }
  if (manifest.v !== SLIDE_ARCHIVE_VERSION) {
    throw new SlideArchiveError('unsupportedVersion', `Unsupported Slides DB version ${String(manifest.v)}`)
  }

  const rawSlides = Array.isArray(manifest.slides) ? manifest.slides : []
  const slides: SlideRecord[] = []
  const seen = new Set<string>()
  let unreadable = 0
  for (const raw of rawSlides) {
    const record = readSlide(raw, files)
    if (!record || seen.has(record.id)) {
      unreadable += 1
      continue
    }
    seen.add(record.id)
    slides.push(record)
  }
  if (slides.length === 0) throw new SlideArchiveError('empty', 'No slides in this file')

  const slideFolders = new Set(slides.map((s) => s.folder))
  const folders = new Map<string, FolderRecord>()
  for (const raw of Array.isArray(manifest.folders) ? manifest.folders : []) {
    const folder = readFolder(raw)
    if (folder && slideFolders.has(folder.name) && !folders.has(folder.name)) folders.set(folder.name, folder)
  }
  for (const slide of slides) {
    if (!folders.has(slide.folder)) {
      folders.set(slide.folder, { name: slide.folder, metadata: null, createdAt: slide.createdAt, updatedAt: slide.createdAt })
    }
  }

  const trashed = new Set(slides.filter((s) => s.status === 'trashed').map((s) => s.id))
  const trash: TrashEntry[] = []
  for (const raw of Array.isArray(manifest.trash) ? manifest.trash : []) {
    const entry = readTrash(raw)
    if (entry && trashed.has(entry.trashPath)) trash.push(entry)
  }

  return { folders: [...folders.values()], slides, trash, unreadable }
}

/** `autoslides-slides-2026-12-06.asbak` (local date). */
export function slideArchiveFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `autoslides-slides-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}${SLIDE_ARCHIVE_EXTENSION}`
}
