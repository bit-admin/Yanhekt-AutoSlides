/**
 * Mourning, for the Tai Po fire (Wang Fuk Court, Hong Kong, 26 November 2025):
 * Tolo Harbour at night under the eight peaks of Pat Sin Leng, and on the
 * water one lantern for each life lost. They light one by one, then stay.
 * Nothing answers the pointer.
 *
 * FOR ANOTHER OCCASION, change here (the words are in MourningHero.vue):
 *  - `LANTERNS`: how many. Here it is the toll, so check a final figure, or
 *    pick a number that claims nothing.
 *  - `RIDGE`: the skyline. These are Pat Sin Leng's peaks; draw the place's
 *    own, or flatten it to an open horizon.
 *  - For a different picture altogether, write another `Scene` and hand it to
 *    MourningHero.vue; the canvas and its timing need no change.
 * Paint in greys: the page is black and white, so a colour only turns grey.
 */
import { clamp, disc, glow, layer, seeded, TAU, wash, type Context, type Scene } from './scene'

/** One for each of the 168 people who died. */
const LANTERNS = 168
/** Seconds from the first lantern to the last. */
const LIGHTING = 14

/** Peaks and saddles from left to right: [across, height], both 0 to 1. */
const RIDGE: readonly (readonly [number, number])[] = [
  [0, 0.16], [0.08, 0.26], [0.16, 0.22], [0.25, 0.4], [0.31, 0.34], [0.38, 0.62], [0.42, 0.53],
  [0.47, 0.76], [0.505, 0.65], [0.55, 0.88], [0.585, 0.75], [0.63, 0.96], [0.665, 0.8], [0.71, 1],
  [0.745, 0.82], [0.785, 0.93], [0.82, 0.72], [0.86, 0.79], [0.91, 0.48], [0.96, 0.36], [1, 0.3],
]

const SHORE = 0.56

interface Lantern {
  x: number
  y: number
  size: number
  phase: number
  /** When it lights, in seconds. */
  at: number
}

export const createMourningScene = (ctx: Context): Scene => {
  let w = 0
  let h = 0
  let time = 0
  let back: Context
  let lamp: Context
  let shine: Context
  let lanterns: Lantern[] = []

  const paintBack = (scale: number): void => {
    const random = seeded(26)
    const shore = h * SHORE
    back = layer(w, h, scale)
    back.fillStyle = wash(back, 0, shore, ['#0b0b0c', '#1f1f22', '#5a5a5f'])
    back.fillRect(0, 0, w, shore)
    for (let i = 0; i < w / 26; i++) {
      back.fillStyle = `rgba(255, 255, 255, ${0.12 + random() * 0.3})`
      disc(back, random() * w, random() * shore * 0.6, 0.35 + random() * 0.45)
    }

    const range = (height: number, shift: number, rough: number, fill: string | CanvasGradient): void => {
      back.beginPath()
      back.moveTo(0, shore)
      for (let x = 0; x <= w; x += 2) {
        const across = clamp(x / w + shift, 0, 1)
        const next = Math.max(1, RIDGE.findIndex(([at]) => at >= across))
        const [fromX, fromY] = RIDGE[next - 1]
        const [toX, toY] = RIDGE[next]
        const t = (across - fromX) / (toX - fromX)
        const smooth = (t * 0.55 + t * t * (3 - 2 * t) * 0.45) * (toY - fromY) + fromY
        const detail = Math.sin(across * 190) * 0.5 + Math.sin(across * 83 + 1.3)
        back.lineTo(x, shore - (smooth + detail * rough) * height)
      }
      back.lineTo(w, shore)
      back.closePath()
      back.fillStyle = fill
      back.fill()
    }
    range(h * 0.32, 0, 0.012, wash(back, h * 0.24, shore, ['#141416', '#29292c']))
    range(h * 0.12, -0.2, 0.03, wash(back, h * 0.46, shore, ['#0c0c0d', '#161618']))

    // Mist where the hills meet the water.
    back.fillStyle = wash(back, shore - h * 0.09, shore + h * 0.03, ['rgba(160, 160, 166, 0)', 'rgba(160, 160, 166, 0.2)', 'rgba(160, 160, 166, 0)'])
    back.fillRect(0, shore - h * 0.09, w, h * 0.12)
    back.globalCompositeOperation = 'destination-over'
    back.fillStyle = wash(back, shore, h, ['#29292c', '#141416', '#09090a'])
    back.fillRect(0, shore, w, h - shore)
  }

  /** A lantern 24 wide in a 96 square, standing on the square's middle line. */
  const paintLantern = (scale: number): void => {
    lamp = layer(96, 96, scale)
    glow(lamp, 48, 37, 37, '255, 255, 255', 0.38)
    lamp.fillStyle = wash(lamp, 20, 48, ['#8f8f92', '#d2d2d4', '#ffffff'])
    lamp.beginPath()
    lamp.moveTo(37, 20)
    lamp.lineTo(59, 20)
    lamp.lineTo(60, 47)
    lamp.lineTo(36, 47)
    lamp.closePath()
    lamp.fill()
    glow(lamp, 48, 40, 13, '255, 255, 255', 0.95)
    lamp.fillStyle = '#3c3c3f'
    lamp.fillRect(36, 19, 24, 1.6)
    lamp.fillRect(33, 46.5, 30, 2.6)

    shine = layer(48, 96, scale)
    for (let i = 0; i < 16; i++) {
      const fade = 1 - i / 16
      shine.fillStyle = `rgba(255, 255, 255, ${0.5 * fade * fade})`
      shine.beginPath()
      shine.ellipse(24 + Math.sin(i * 2.4) * 2.2, 3 + i * 5.6, 11 * (0.45 + fade * 0.55), 1.7, 0, 0, TAU)
      shine.fill()
    }
  }

  const placeLanterns = (): void => {
    const random = seeded(168)
    const near = clamp(Math.min(h * 0.052, w * 0.016), 5.5, 15)
    const placed: Lantern[] = []
    for (let i = 0; i < LANTERNS; i++) {
      // Of a few places, the one farthest from the others for its distance.
      let best: Lantern | null = null
      let bestRoom = -1
      for (let attempt = 0; attempt < 14; attempt++) {
        const depth = random() ** 1.15
        const size = near * (0.24 + 0.76 * depth)
        const x = (0.012 + random() * 0.976) * w
        const y = h * (SHORE + 0.035 + depth * (0.955 - SHORE - 0.035))
        const room = placed.reduce(
          (least, other) => Math.min(least, Math.hypot(other.x - x, (other.y - y) * 2.6) / (other.size + size)),
          Infinity,
        )
        if (room > bestRoom) {
          bestRoom = room
          best = { x, y, size, phase: random() * TAU, at: 0 }
        }
      }
      placed.push(best as Lantern)
    }
    // Lit in no order anyone could follow; slowly at first.
    placed.forEach((lantern, i) => {
      lantern.at = 0.6 + LIGHTING * Math.sqrt(i / LANTERNS)
    })
    lanterns = placed.sort((a, b) => a.y - b.y)
  }

  const draw = (): void => {
    ctx.drawImage(back.canvas, 0, 0, w, h)
    for (const { x, y, size, phase, at } of lanterns) {
      const lit = clamp((time - at) / 2.2, 0, 1)
      if (lit === 0) continue
      const flame = 0.9 + 0.1 * Math.sin(time * 1.3 + phase) * Math.sin(time * 0.7 + phase * 2)
      const unit = size / 24
      const left = x + Math.sin(time * 0.16 + phase) * size * 0.35
      const top = y + Math.sin(time * 0.6 + phase) * size * 0.04
      const width = 48 * unit * (1 + 0.1 * Math.sin(time * 1.1 + phase))
      ctx.globalAlpha = lit * flame * 0.75
      ctx.drawImage(shine.canvas, left - width / 2, top, width, 96 * unit)
      ctx.globalAlpha = lit * flame
      ctx.drawImage(lamp.canvas, left - 48 * unit, top - 48 * unit, 96 * unit, 96 * unit)
    }
    ctx.globalAlpha = 1
  }

  return {
    resize(width, height, scale) {
      w = width
      h = height
      paintBack(scale)
      paintLantern(scale)
      placeLanterns()
    },
    frame(dt) {
      time += dt
      draw()
    },
    still() {
      time = LIGHTING + 4
      draw()
    },
  }
}
