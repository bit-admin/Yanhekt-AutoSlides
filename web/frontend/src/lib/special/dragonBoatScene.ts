/**
 * Dragon Boat: a crew rows down a jade river between misty peaks. A click is
 * the drum: the boat springs forward and the water jumps.
 */
import { between, clamp, disc, glow, greet, layer, NARROW, seeded, TAU, wash, type Context, type Scene } from './scene'

const ROWERS = 7
const RIVER = 0.63

interface Drop {
  x: number
  y: number
  vx: number
  vy: number
  life: number
}

export const createDragonBoatScene = (ctx: Context, words: string[]): Scene => {
  let w = 0
  let h = 0
  let time = 0
  let stroke = 0
  let boatX = 0
  let spurt = 0
  let back: Context
  let mist: Context
  let drops: Drop[] = []
  let rings: { x: number; y: number; age: number }[] = []
  let reeds: { x: number; tall: number; phase: number; lean: number; tone: string }[] = []

  const narrow = (): boolean => w < NARROW
  /** The boat's unit: about a rower's height. */
  const unit = (): number => h * (narrow() ? 0.095 : 0.135)
  const line = (): number => h * 0.8

  const paint = (scale: number): void => {
    const random = seeded(55)
    const shore = h * RIVER
    back = layer(w, h, scale)
    back.fillStyle = wash(back, 0, shore, ['#bfe3d6', '#e2f1e0', '#fbf2d5'])
    back.fillRect(0, 0, w, h)
    glow(back, w * 0.83, h * 0.24, h * 0.5, '255, 244, 200', 0.95)
    back.fillStyle = '#fff9e4'
    disc(back, w * 0.83, h * 0.24, h * 0.075)

    /** Steep, round-topped peaks standing apart, as at Guilin. */
    const peaks = (count: number, low: number, high: number, top: string, foot: string): void => {
      for (let i = 0; i < count; i++) {
        const x = ((i + 0.15 + random() * 0.7) / count) * w
        // Lower behind the words.
        const tall = h * (low + random() * (high - low)) * (x < w * (narrow() ? 0.6 : 0.4) ? 0.5 : 1)
        const half = tall * (0.34 + random() * 0.24)
        back.fillStyle = wash(back, shore - tall, shore, [top, foot])
        back.beginPath()
        back.moveTo(x - half * 1.35, shore)
        back.bezierCurveTo(x - half * 0.8, shore - tall * 0.25, x - half * 0.75, shore - tall, x - half * 0.05, shore - tall)
        back.bezierCurveTo(x + half * 0.65, shore - tall, x + half * 0.7, shore - tall * 0.3, x + half * 1.35, shore)
        back.fill()
      }
    }
    const spread = clamp(w / h / 3.8, 0.5, 1.6)
    peaks(Math.round(13 * spread), 0.22, 0.44, '#a9d2c4', '#dcece0')
    peaks(Math.round(10 * spread), 0.16, 0.36, '#6fb2a0', '#c2dfd1')
    peaks(Math.round(9 * spread), 0.07, 0.22, '#3f8f7c', '#8fc4b0')

    back.fillStyle = wash(back, shore, h, ['#a5d5c4', '#4fa28f', '#227263'])
    back.fillRect(0, shore, w, h - shore)
    back.strokeStyle = 'rgba(255, 255, 255, 0.32)'
    for (let i = 0; i < w / 11; i++) {
      const down = random()
      const y = shore + 3 + down * (h - shore - 5)
      const x = random() * w
      back.lineWidth = 0.6 + down
      back.beginPath()
      back.moveTo(x, y)
      back.quadraticCurveTo(x + 6 + down * 12, y - 1.4, x + 12 + down * 26, y)
      back.stroke()
    }

    mist = layer(w * 1.5, h * 0.24, 1)
    for (let i = 0; i < 16; i++) {
      const r = h * (0.06 + random() * 0.05)
      mist.save()
      mist.translate(r * 4 + random() * (w * 1.5 - r * 8), h * 0.12)
      mist.scale(3.6, 1)
      glow(mist, 0, 0, r, '255, 255, 255', 0.6)
      mist.restore()
    }
  }

  const splash = (x: number, y: number, count: number, force: number): void => {
    for (let i = 0; i < count; i++) {
      drops.push({ x, y, vx: between(-0.5, 0.35) * force, vy: between(-1, -0.35) * force, life: between(0.4, 0.8) })
    }
    drops = drops.slice(-300)
  }

  const drawBoat = (): void => {
    const u = unit()
    const half = u * 5
    const bob = Math.sin(time * 1.6) * u * 0.05
    ctx.save()
    ctx.translate(boatX, line() + bob)
    ctx.rotate(Math.sin(time * 1.1) * 0.006 - spurt * 0.012)

    ctx.fillStyle = 'rgba(16, 74, 64, 0.35)'
    ctx.beginPath()
    ctx.ellipse(0, u * 0.42, half * 1.1, u * 0.16, 0, 0, TAU)
    ctx.fill()

    // The crew, stern to bow, all on one stroke.
    const pull = Math.sin(stroke)
    for (let i = 0; i < ROWERS; i++) {
      const x = -half * 0.72 + (i / (ROWERS - 1)) * half * 1.24
      const lean = 0.18 + pull * 0.26
      const head = { x: x + Math.sin(lean) * u * 0.78, y: -Math.cos(lean) * u * 0.78 }
      ctx.lineCap = 'round'
      ctx.strokeStyle = i % 2 ? '#e0483a' : '#f0a52f'
      ctx.lineWidth = u * 0.3
      ctx.beginPath()
      ctx.moveTo(x, -u * 0.05)
      ctx.lineTo(x + Math.sin(lean) * u * 0.42, -Math.cos(lean) * u * 0.42)
      ctx.stroke()
      ctx.fillStyle = '#e9b184'
      disc(ctx, head.x, head.y, u * 0.155)
      ctx.fillStyle = '#7a1c20'
      ctx.beginPath()
      ctx.arc(head.x, head.y - u * 0.02, u * 0.165, Math.PI, TAU)
      ctx.fill()

      const grip = { x: x + u * (0.42 + pull * 0.18), y: -u * 0.38 }
      const blade = { x: x + u * (0.2 + pull * 0.62), y: u * (0.42 - Math.max(0, Math.cos(stroke)) * 0.34) }
      ctx.strokeStyle = '#e9b184'
      ctx.lineWidth = u * 0.09
      ctx.beginPath()
      ctx.moveTo(x + Math.sin(lean) * u * 0.42, -Math.cos(lean) * u * 0.42)
      ctx.lineTo(grip.x, grip.y)
      ctx.stroke()
      ctx.strokeStyle = '#7b4a22'
      ctx.lineWidth = u * 0.055
      ctx.beginPath()
      ctx.moveTo(grip.x + (grip.x - blade.x) * 0.3, grip.y + (grip.y - blade.y) * 0.3)
      ctx.lineTo(blade.x, blade.y)
      ctx.stroke()
      ctx.save()
      ctx.translate(blade.x, blade.y)
      ctx.rotate(Math.atan2(blade.y - grip.y, blade.x - grip.x))
      ctx.fillStyle = '#c98b3f'
      ctx.beginPath()
      ctx.ellipse(-u * 0.05, 0, u * 0.2, u * 0.075, 0, 0, TAU)
      ctx.fill()
      ctx.restore()
    }

    // The drummer stands in the bow, facing the crew.
    const drummer = half * 0.8
    ctx.strokeStyle = '#2f5fa8'
    ctx.lineWidth = u * 0.3
    ctx.beginPath()
    ctx.moveTo(drummer, -u * 0.1)
    ctx.lineTo(drummer, -u * 0.68)
    ctx.stroke()
    ctx.fillStyle = '#e9b184'
    disc(ctx, drummer, -u * 1.02, u * 0.16)
    ctx.fillStyle = '#c8262b'
    ctx.fillRect(drummer - u * 0.17, -u * 1.12, u * 0.34, u * 0.07)
    const drum = drummer - u * 0.52
    ctx.fillStyle = '#b81f26'
    ctx.beginPath()
    ctx.roundRect(drum - u * 0.24, -u * 0.62, u * 0.48, u * 0.5, u * 0.1)
    ctx.fill()
    ctx.fillStyle = '#fbe7bd'
    ctx.beginPath()
    ctx.ellipse(drum, -u * 0.62, u * 0.25, u * 0.07, 0, 0, TAU)
    ctx.fill()
    ctx.strokeStyle = '#e9b184'
    ctx.lineWidth = u * 0.08
    for (const beat of [0, Math.PI]) {
      const up = Math.max(0, Math.sin(stroke * 2 + beat))
      ctx.beginPath()
      ctx.moveTo(drummer, -u * 0.76)
      ctx.lineTo(drummer - u * 0.26, -u * (0.72 + up * 0.35))
      ctx.lineTo(drum + u * 0.06, -u * (0.66 + up * 0.55))
      ctx.stroke()
    }

    // Hull.
    ctx.fillStyle = wash(ctx, -u * 0.2, u * 0.45, ['#d8342f', '#a01c22'])
    ctx.beginPath()
    ctx.moveTo(-half * 1.04, -u * 0.42)
    ctx.quadraticCurveTo(-half * 0.85, -u * 0.06, -half * 0.6, -u * 0.06)
    ctx.lineTo(half * 0.75, -u * 0.06)
    ctx.quadraticCurveTo(half * 0.95, -u * 0.08, half * 1.02, -u * 0.4)
    ctx.quadraticCurveTo(half * 1.06, u * 0.2, half * 0.8, u * 0.4)
    ctx.lineTo(-half * 0.8, u * 0.4)
    ctx.quadraticCurveTo(-half * 1.02, u * 0.2, -half * 1.04, -u * 0.42)
    ctx.fill()
    ctx.strokeStyle = '#f7c851'
    ctx.lineWidth = u * 0.045
    ctx.beginPath()
    ctx.moveTo(-half * 0.9, -u * 0.0)
    ctx.lineTo(half * 0.88, 0)
    ctx.stroke()
    ctx.lineWidth = u * 0.03
    for (let i = 0; i < 25; i++) {
      ctx.beginPath()
      ctx.arc(-half * 0.8 + (i / 24) * half * 1.62, u * 0.07, u * 0.16, 0, Math.PI)
      ctx.stroke()
    }

    // Tail.
    ctx.strokeStyle = '#c72b2a'
    ctx.lineWidth = u * 0.24
    ctx.beginPath()
    ctx.moveTo(-half * 0.98, -u * 0.2)
    ctx.quadraticCurveTo(-half * 1.14, -u * 0.6, -half * 1.05, -u * 1.05)
    ctx.stroke()
    ctx.fillStyle = '#f7c851'
    for (const turn of [-0.7, -0.15, 0.4]) {
      ctx.save()
      ctx.translate(-half * 1.05, -u * 1.02)
      ctx.rotate(turn + Math.sin(time * 2.2) * 0.08)
      ctx.beginPath()
      ctx.ellipse(0, -u * 0.26, u * 0.085, u * 0.3, 0, 0, TAU)
      ctx.fill()
      ctx.restore()
    }

    // Neck and head.
    ctx.save()
    ctx.translate(half * 0.98, -u * 0.12)
    ctx.scale(u, u)
    ctx.strokeStyle = '#f7c851'
    ctx.lineWidth = 0.1
    ctx.beginPath()
    for (let i = 0; i < 5; i++) {
      const t = i / 5
      ctx.moveTo(-0.12 + t * 0.12, -t * 1.05)
      ctx.lineTo(-0.36 + t * 0.12, -0.14 - t * 1.05)
    }
    ctx.stroke()
    ctx.strokeStyle = '#d8342f'
    ctx.lineWidth = 0.38
    ctx.beginPath()
    ctx.moveTo(-0.05, 0.12)
    ctx.quadraticCurveTo(0.16, -0.6, 0.12, -1.05)
    ctx.stroke()
    ctx.fillStyle = '#d8342f'
    ctx.beginPath()
    ctx.moveTo(-0.16, -1.02)
    ctx.quadraticCurveTo(-0.12, -1.46, 0.3, -1.42)
    ctx.quadraticCurveTo(0.6, -1.38, 0.86, -1.3)
    ctx.quadraticCurveTo(1.06, -1.32, 1.04, -1.14)
    ctx.quadraticCurveTo(0.8, -1.06, 0.5, -1.06)
    ctx.quadraticCurveTo(0.76, -0.98, 0.9, -0.9)
    ctx.quadraticCurveTo(0.6, -0.74, 0.26, -0.86)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#fff6dc'
    for (const at of [0.62, 0.76, 0.9]) {
      ctx.beginPath()
      ctx.moveTo(at - 0.05, -1.08)
      ctx.lineTo(at + 0.05, -1.09)
      ctx.lineTo(at, -0.98)
      ctx.fill()
    }
    disc(ctx, 0.32, -1.24, 0.1)
    ctx.fillStyle = '#1c1a1a'
    disc(ctx, 0.35, -1.23, 0.052)
    ctx.fillStyle = '#7a1218'
    disc(ctx, 0.93, -1.22, 0.032)
    ctx.strokeStyle = '#f7c851'
    ctx.lineWidth = 0.075
    ctx.beginPath()
    ctx.moveTo(0.14, -1.38)
    ctx.quadraticCurveTo(-0.04, -1.66, -0.34, -1.7)
    ctx.moveTo(0, -1.56)
    ctx.lineTo(-0.02, -1.78)
    ctx.moveTo(-0.1, -1.14)
    ctx.quadraticCurveTo(-0.32, -1.2, -0.42, -1.36)
    ctx.moveTo(-0.1, -0.98)
    ctx.quadraticCurveTo(-0.34, -0.98, -0.46, -1.1)
    ctx.stroke()
    ctx.lineWidth = 0.035
    const curl = Math.sin(time * 2.6) * 0.08
    ctx.beginPath()
    ctx.moveTo(0.98, -1.18)
    ctx.quadraticCurveTo(1.32, -1.2 + curl, 1.36, -0.88 + curl)
    ctx.moveTo(0.52, -0.82)
    ctx.quadraticCurveTo(0.56, -0.6, 0.42 + curl, -0.46)
    ctx.moveTo(0.4, -0.84)
    ctx.quadraticCurveTo(0.42, -0.64, 0.28 + curl, -0.52)
    ctx.stroke()
    ctx.restore()

    // Flag at the stern.
    ctx.strokeStyle = '#7b4a22'
    ctx.lineWidth = u * 0.05
    const pole = -half * 0.88
    ctx.beginPath()
    ctx.moveTo(pole, -u * 0.1)
    ctx.lineTo(pole, -u * 1.75)
    ctx.stroke()
    ctx.fillStyle = '#f0a52f'
    ctx.beginPath()
    ctx.moveTo(pole, -u * 1.75)
    ctx.quadraticCurveTo(pole - u * 0.4, -u * (1.85 + 0.1 * Math.sin(time * 4)), pole - u * 0.85, -u * (1.52 + 0.08 * Math.sin(time * 4 + 1)))
    ctx.quadraticCurveTo(pole - u * 0.4, -u * (1.4 + 0.1 * Math.sin(time * 4 + 2)), pole, -u * 1.28)
    ctx.fill()
    ctx.restore()
  }

  const step = (dt: number): void => {
    time += dt
    spurt = Math.max(0, spurt - dt * 0.55)
    const before = Math.sin(stroke)
    stroke += dt * (3.4 + spurt * 5)
    const u = unit()
    boatX += dt * u * (0.42 + 0.22 * Math.max(0, -Math.cos(stroke)) + spurt * 2.6)
    if (boatX > w + u * 8) boatX = -u * 8
    // The blades go in as the crew reaches forward.
    if (before < 0.9 && Math.sin(stroke) >= 0.9) {
      for (let i = 0; i < ROWERS; i++) {
        splash(boatX - u * 3.6 + (i / (ROWERS - 1)) * u * 6.2 + u * 0.75, line() + u * 0.42, 2 + Math.round(spurt * 5), u * (1.5 + spurt * 1.5))
      }
    }
    for (const drop of drops) {
      drop.vy += h * 1.5 * dt
      drop.x += drop.vx * dt
      drop.y += drop.vy * dt
      drop.life -= dt
    }
    drops = drops.filter((drop) => drop.life > 0)
    for (const ring of rings) ring.age += dt
    rings = rings.filter((ring) => ring.age < 1.8)
  }

  const draw = (): void => {
    ctx.drawImage(back.canvas, 0, 0, w, h)
    const drift = (time * 5) % (w * 0.5)
    ctx.drawImage(mist.canvas, -drift, h * (RIVER - 0.14), w * 1.5, h * 0.24)
    for (let i = 0; i < 12; i++) {
      const u = unit()
      const back = i / 12
      ctx.fillStyle = `rgba(255, 255, 255, ${0.34 * (1 - back)})`
      ctx.beginPath()
      ctx.ellipse(boatX - u * (4.6 + back * 5), line() + u * (0.42 + Math.sin(time * 5 + i) * 0.03), u * (0.6 + back * 0.6), u * (0.04 + back * 0.05), 0, 0, TAU)
      ctx.fill()
    }
    for (const ring of rings) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.7 * (1 - ring.age / 1.8)})`
      ctx.lineWidth = 1.4
      for (const lag of [0, 0.3]) {
        const r = Math.max(0, ring.age - lag) * h * 0.24
        ctx.beginPath()
        ctx.ellipse(ring.x, ring.y, r, r * 0.26, 0, 0, TAU)
        ctx.stroke()
      }
    }
    drawBoat()
    ctx.fillStyle = 'rgba(244, 255, 250, 0.9)'
    for (const drop of drops) disc(ctx, drop.x, drop.y, 0.7 + drop.life * 1.3)
    // Sweet flag, hung on doors for the festival, along the near bank.
    for (const { x, tall, phase, lean, tone } of reeds) {
      const sway = (lean + Math.sin(time * 0.9 + phase) * 0.05) * tall
      ctx.fillStyle = tone
      ctx.beginPath()
      ctx.moveTo(x - tall * 0.03, h + 2)
      ctx.quadraticCurveTo(x - tall * 0.02 + sway * 0.3, h - tall * 0.6, x + sway, h - tall)
      ctx.quadraticCurveTo(x + tall * 0.05 + sway * 0.3, h - tall * 0.55, x + tall * 0.035, h + 2)
      ctx.fill()
    }
    greet(ctx, w, h, words, { ink: '#14483d', soft: '#2a6355', shadow: 'rgba(255, 255, 255, 0.9)', lift: 0.34 })
  }

  return {
    resize(width, height, scale) {
      const first = w === 0
      w = width
      h = height
      paint(scale)
      if (first) boatX = w * (narrow() ? 0.42 : 0.5)
      const random = seeded(9)
      const tones = ['#1f6b4f', '#2f8560', '#185640']
      reeds = Array.from({ length: Math.round(w / 26) }, (_, i) => {
        const at = random()
        return {
          x: (i % 2 ? 1 - at ** 1.6 * 0.2 : at ** 1.6 * 0.24) * w,
          tall: h * (0.12 + random() * 0.24),
          phase: random() * TAU,
          lean: (random() - 0.5) * 0.4,
          tone: tones[i % 3],
        }
      })
    },
    frame(dt) {
      step(dt)
      draw()
    },
    still: draw,
    press(x, y) {
      spurt = 1
      const at = Math.max(y, h * (RIVER + 0.05))
      rings.push({ x, y: at, age: 0 })
      splash(x, at, 14, h * 0.5)
    },
  }
}
