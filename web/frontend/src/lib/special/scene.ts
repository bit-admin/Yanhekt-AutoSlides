/** What SceneCanvas drives: a scene that draws itself on one canvas, in CSS pixels. */
export interface Scene {
  /** Lay out for a new size; called before the first frame. */
  resize(width: number, height: number, scale: number): void
  /** Advance by `dt` seconds and draw. */
  frame(dt: number): void
  /** One finished picture, for people who prefer reduced motion. */
  still(): void
  /** The pointer's position, null once it leaves. */
  point?(x: number | null, y: number): void
  /** A click or a tap. */
  press?(x: number, y: number): void
}

export type Context = CanvasRenderingContext2D

export const TAU = Math.PI * 2

/** The header greeting's serif. */
export const SERIF = "ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif"

/** The Song faces, for Chinese set beside the serif. */
export const SONG = "'Songti SC', 'Noto Serif CJK SC', 'Noto Serif SC', 'Source Han Serif SC', SimSun, serif"

/** Narrower than this a scene lays itself out for a phone. */
export const NARROW = 620

export const between = (low: number, high: number): number => low + Math.random() * (high - low)
export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

/** Repeatable random numbers, so a resize redraws the same stars and trees. */
export const seeded = (seed: number): (() => number) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

/** An off-screen canvas that draws in CSS pixels. */
export const layer = (width: number, height: number, scale: number): Context => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: scale === 1 }) as Context
  ctx.scale(scale, scale)
  return ctx
}

export const disc = (ctx: Context, x: number, y: number, r: number): void => {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}

/** A soft round glow; `rgb` is "r, g, b". */
export const glow = (ctx: Context, x: number, y: number, r: number, rgb: string, alpha: number): void => {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, r)
  fill.addColorStop(0, `rgba(${rgb}, ${alpha})`)
  fill.addColorStop(1, `rgba(${rgb}, 0)`)
  ctx.fillStyle = fill
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}

/** Top to bottom, evenly spaced. */
export const wash = (ctx: Context, top: number, bottom: number, colours: string[]): CanvasGradient => {
  const fill = ctx.createLinearGradient(0, top, 0, bottom)
  colours.forEach((colour, i) => fill.addColorStop(i / (colours.length - 1), colour))
  return fill
}

/** A greeting, Chinese over English, at the scene's left; `lift` is the Chinese line's place, 0 to 1. */
export const greet = (
  ctx: Context,
  w: number,
  h: number,
  [chinese, english]: string[],
  look: { ink: string; soft: string; shadow: string; lift?: number },
): void => {
  const narrow = w < NARROW
  const big = Math.min(w * (narrow ? 0.115 : 0.07), h * 0.27)
  const x = w * (narrow ? 0.06 : 0.05)
  const y = h * (look.lift ?? 0.43)
  ctx.save()
  ctx.shadowColor = look.shadow
  ctx.shadowBlur = big * 0.35
  ctx.fillStyle = look.ink
  ctx.font = `700 ${big}px ${SONG}`
  // Spaced by hand: canvas letter spacing is not in every browser.
  ;[...chinese].forEach((sign, i) => ctx.fillText(sign, x + i * big * 1.1, y))
  ctx.fillStyle = look.soft
  ctx.font = `italic 400 ${big * 0.42}px ${SERIF}`
  ctx.fillText(english, x + big * 0.04, y + big * 0.72)
  ctx.restore()
}

/** A hall in silhouette, its roof ends turned up; `x` its middle, `y` its foot. */
export const hall = (ctx: Context, x: number, y: number, size: number, wall: string, roof: string): void => {
  const tier = (base: number, half: number, rise: number): void => {
    ctx.fillStyle = roof
    ctx.beginPath()
    ctx.moveTo(x - half * 1.12, base - size * 0.07)
    ctx.quadraticCurveTo(x - half * 0.72, base - size * 0.01, x - half * 0.5, base - rise)
    ctx.lineTo(x + half * 0.5, base - rise)
    ctx.quadraticCurveTo(x + half * 0.72, base - size * 0.01, x + half * 1.12, base - size * 0.07)
    ctx.quadraticCurveTo(x + half * 0.8, base + size * 0.04, x, base + size * 0.04)
    ctx.quadraticCurveTo(x - half * 0.8, base + size * 0.04, x - half * 1.12, base - size * 0.07)
    ctx.fill()
  }
  ctx.fillStyle = wall
  ctx.fillRect(x - size * 0.52, y - size * 0.4, size * 1.04, size * 0.4)
  ctx.fillRect(x - size * 0.36, y - size * 0.8, size * 0.72, size * 0.4)
  tier(y - size * 0.38, size * 0.74, size * 0.2)
  tier(y - size * 0.74, size * 0.54, size * 0.26)
}
