// Slide chapters in the recorded player (the strip, the trigger, the phone
// sheet) and the gallery rows, built from Yanhe 2.0 server slides. Pure.

import type { ExtractedSlide } from './processing'
import type { Yanhe2Slide } from './yanhe2Slides'

/** Seek slightly into the chapter so keyframe-early lands still match it. */
export const CHAPTER_SEEK_INSET_SEC = 0.05

export interface SlideChapterCard {
  id: string
  index: number
  startTime: number
  endTime: number
  imageUrl: string
}

/** `01`, `02`, … — the number a chapter shows on every surface that lists it. */
export function chapterOrdinal(chapter: SlideChapterCard): string {
  return String(chapter.index + 1).padStart(2, '0')
}

/** `m:ss` / `h:mm:ss`, as the chapter strip, the chapter sheet and the gallery label slides. */
export function formatChapterTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${m}:${String(r).padStart(2, '0')}`
}

/**
 * Where to land when a chapter card is tapped: nudged just past the boundary so
 * the seek resolves inside the chapter rather than on the frame before it.
 */
export function chapterSeekTarget(chapter: SlideChapterCard): number {
  const t = chapter.startTime
  return Number.isFinite(t) && t > 0 ? t + CHAPTER_SEEK_INSET_SEC : Math.max(0, t || 0)
}

/** One chapter per server slide, each running until the next one appears. */
export function chaptersOf(slides: Yanhe2Slide[]): SlideChapterCard[] {
  return slides.map((slide, index) => ({
    id: `server_${index}_${slide.seconds}`,
    index,
    startTime: slide.seconds,
    endTime: slides[index + 1]?.seconds ?? Number.POSITIVE_INFINITY,
    imageUrl: slide.url,
  }))
}

/** The gallery's rows: `Slide_001.jpg`, … with the time each appeared. */
export function gallerySlidesOf(slides: Yanhe2Slide[]): ExtractedSlide[] {
  const width = Math.max(3, String(slides.length).length)
  return slides.map((slide, index) => ({
    id: `server-slide-${index}`,
    title: `Slide_${String(index + 1).padStart(width, '0')}.jpg`,
    timestamp: formatChapterTime(slide.seconds),
    imageData: null,
    dataUrl: slide.url,
  }))
}
