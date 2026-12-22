/**
 * Spring Festival: cut paper in reds and gold. Lanterns sway before a gold sun
 * that carries the year's animal, and plum petals fall. The pointer is the
 * breeze; a click throws a handful of gold and red paper.
 */
import { between, clamp, disc, glow, greet, hall, layer, NARROW, seeded, SONG, TAU, wash, type Context, type Scene } from './scene'

interface Lantern {
  x: number
  drop: number
  size: number
  phase: number
}

interface Paper {
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  spin: number
  size: number
  colour: string
  life: number
}

const GOLD = '#f6c65b'
const PAPERS = ['#ffd978', '#f6c65b', '#ff6a55', '#fff0c9', '#e8322b']

export const createSpringFestivalScene = (ctx: Context, words: string[], animal: string): Scene => {
  let w = 0
  let h = 0
  let time = 0
  let breeze = 0
  let breezeTarget = 0
  let back: Context
  let front: Context
  let lamp: Context
  let lanterns: Lantern[] = []
  let petals: { x: number; y: number; size: number; phase: number; speed: number }[] = []
  let papers: Paper[] = []

  const narrow = (): boolean => w < NARROW

  /** Rows of overlapping wave scales, as on brocade. */
  const waves = (on: Context, top: number, r: number, fills: string[]): void => {
    let row = 0
    for (let y = top; y < h + r; y += r * 0.52) {
      for (let x = row % 2 ? -r : 0; x < w + r; x += r * 2) {
        on.save()
        on.shadowColor = 'rgba(70, 0, 6, 0.45)'
        on.shadowBlur = r * 0.25
        on.fillStyle = fills[Math.min(row, fills.length - 1)]
        disc(on, x, y + r, r)
        on.restore()
        on.strokeStyle = 'rgba(246, 198, 91, 0.6)'
        on.lineWidth = Math.max(0.7, r * 0.035)
        for (const ring of [0.95, 0.68, 0.41]) {
          on.beginPath()
          on.arc(x, y + r, r * ring, Math.PI, TAU)
          on.stroke()
        }
      }
      row++
    }
  }

  const cloud = (on: Context, x: number, y: number, s: number, colour: string): void => {
    on.save()
    on.strokeStyle = colour
    on.lineWidth = s * 0.075
    on.lineCap = 'round'
    on.beginPath()
    on.moveTo(x - s * 1.5, y)
    on.lineTo(x + s * 1.5, y)
    on.moveTo(x - s * 0.9, y)
    on.arc(x - s * 0.62, y - s * 0.28, s * 0.4, Math.PI * 0.8, Math.PI * 2.35)
    on.moveTo(x - s * 0.1, y - s * 0.5)
    on.arc(x + s * 0.28, y - s * 0.42, s * 0.5, Math.PI * 1.05, Math.PI * 2.5)
    on.moveTo(x - s * 1.1, y + s * 0.24)
    on.lineTo(x + s * 0.7, y + s * 0.24)
    on.stroke()
    on.restore()
  }

  const blossom = (on: Context, x: number, y: number, r: number, turn: number): void => {
    on.fillStyle = '#ffd3cf'
    for (let i = 0; i < 5; i++) {
      const a = turn + (i / 5) * TAU
      disc(on, x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.52)
    }
    on.fillStyle = '#d8323a'
    disc(on, x, y, r * 0.26)
    on.fillStyle = GOLD
    for (let i = 0; i < 5; i++) {
      const a = turn + 0.6 + (i / 5) * TAU
      disc(on, x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.09)
    }
  }

  const paint = (scale: number): void => {
    const random = seeded(88)
    back = layer(w, h, scale)
    back.fillStyle = wash(back, 0, h, ['#8d0c17', '#b8161d', '#d8352a'])
    back.fillRect(0, 0, w, h)
    cloud(back, w * 0.5, h * 0.2, h * 0.07, 'rgba(246, 198, 91, 0.35)')
    cloud(back, w * 0.93, h * 0.66, h * 0.075, 'rgba(246, 198, 91, 0.35)')
    if (!narrow()) cloud(back, w * 0.44, h * 0.62, h * 0.06, 'rgba(246, 198, 91, 0.28)')

    const sun = { x: w * (narrow() ? 0.78 : 0.73), y: h * 0.46, r: h * (narrow() ? 0.27 : 0.355) }
    glow(back, sun.x, sun.y, sun.r * 1.9, '255, 206, 110', 0.5)
    back.save()
    back.shadowColor = 'rgba(80, 0, 6, 0.5)'
    back.shadowBlur = sun.r * 0.2
    back.fillStyle = wash(back, sun.y - sun.r, sun.y + sun.r, ['#ffe39a', '#f4bd4c'])
    disc(back, sun.x, sun.y, sun.r)
    back.restore()
    back.strokeStyle = 'rgba(178, 24, 28, 0.75)'
    back.lineWidth = sun.r * 0.022
    for (const ring of [0.92, 0.87]) {
      back.beginPath()
      back.arc(sun.x, sun.y, sun.r * ring, 0, TAU)
      back.stroke()
    }
    back.fillStyle = '#b3151d'
    back.font = `900 ${sun.r * 0.98}px ${SONG}`
    back.textAlign = 'center'
    back.textBaseline = 'middle'
    back.fillText(animal, sun.x, sun.y - sun.r * 0.04)

    front = layer(w, h, scale)
    front.save()
    front.shadowColor = 'rgba(60, 0, 5, 0.5)'
    front.shadowBlur = h * 0.03
    hall(front, sun.x, h * 0.9, h * 0.25, '#8a0d15', '#6f0911')
    hall(front, sun.x - h * 0.4, h * 0.88, h * 0.17, '#970f17', '#7c0b13')
    hall(front, sun.x + h * 0.4, h * 0.88, h * 0.17, '#970f17', '#7c0b13')
    front.restore()
    waves(front, h * 0.8, h * 0.11, ['#c3201f', '#a9151b', '#8d0c17'])

    // A plum branch reaching in from the right.
    const reach = h * (narrow() ? 0.5 : 0.95)
    const from = { x: w + 6, y: h * 0.06 }
    const branch = (points: [number, number][], thick: number): void => {
      front.strokeStyle = '#4d0a10'
      front.lineWidth = thick
      front.lineCap = 'round'
      front.lineJoin = 'round'
      front.beginPath()
      points.forEach(([x, y]) => front.lineTo(from.x - x * reach, from.y + y * reach))
      front.stroke()
    }
    branch([[0, 0], [0.2, 0.07], [0.36, 0.05], [0.52, 0.13]], h * 0.02)
    branch([[0.52, 0.13], [0.66, 0.11], [0.78, 0.16]], h * 0.011)
    branch([[0.2, 0.07], [0.26, 0.2], [0.37, 0.27]], h * 0.012)
    branch([[0.36, 0.05], [0.44, -0.03]], h * 0.01)
    for (const [x, y, r] of [
      [0.12, 0.03, 1.1], [0.24, 0.12, 0.9], [0.31, 0.03, 1.25], [0.38, 0.27, 1.1], [0.47, 0.1, 1],
      [0.28, 0.21, 0.75], [0.58, 0.12, 0.8], [0.68, 0.1, 1.05], [0.79, 0.165, 0.8], [0.44, -0.02, 0.7],
    ]) {
      blossom(front, from.x - x * reach, from.y + y * reach, h * 0.032 * r, random() * TAU)
    }

    // One lantern, 100 wide, hung from the layer's top middle.
    lamp = layer(180, 220, scale)
    glow(lamp, 90, 70, 88, '255, 170, 80', 0.5)
    lamp.fillStyle = '#7d0a12'
    lamp.fillRect(89, 0, 2, 22)
    lamp.fillStyle = wash(lamp, 28, 112, ['#ff5a3c', '#e3261f', '#b0121a'])
    lamp.beginPath()
    lamp.ellipse(90, 70, 50, 42, 0, 0, TAU)
    lamp.fill()
    glow(lamp, 90, 74, 40, '255, 214, 130', 0.75)
    lamp.strokeStyle = 'rgba(255, 214, 120, 0.7)'
    lamp.lineWidth = 1.6
    for (const rib of [16, 34]) {
      lamp.beginPath()
      lamp.ellipse(90, 70, rib, 42, 0, 0, TAU)
      lamp.stroke()
    }
    lamp.fillStyle = GOLD
    lamp.beginPath()
    lamp.roundRect(66, 22, 48, 10, 3)
    lamp.roundRect(66, 108, 48, 10, 3)
    lamp.fill()
    lamp.strokeStyle = GOLD
    lamp.lineWidth = 2
    for (let i = -3; i <= 3; i++) {
      lamp.beginPath()
      lamp.moveTo(90 + i * 2, 118)
      lamp.quadraticCurveTo(90 + i * 3, 140, 90 + i * 3.4, 166)
      lamp.stroke()
    }
  }

  const drawLantern = ({ x, drop, size, phase }: Lantern): void => {
    const unit = size / 100
    ctx.save()
    ctx.translate(x, -4)
    ctx.rotate(0.05 * Math.sin(time * 0.9 + phase) + breeze * 0.09)
    ctx.fillStyle = '#6f0911'
    ctx.fillRect(-0.7, 0, 1.4, drop + 4)
    ctx.drawImage(lamp.canvas, -90 * unit, drop, 180 * unit, 220 * unit)
    ctx.restore()
  }

  const step = (dt: number): void => {
    time += dt
    breeze += (breezeTarget - breeze) * Math.min(1, dt * 1.6)
    for (const petal of petals) {
      petal.y += petal.speed * dt
      petal.x += (Math.sin(time + petal.phase) * 12 - 9 + breeze * 60) * dt
      if (petal.y > h + 8) {
        petal.y = -8
        petal.x = between(w * 0.3, w * 1.1)
      }
    }
    const drag = Math.exp(-dt * 1.8)
    for (const paper of papers) {
      paper.vx *= drag
      paper.vy = paper.vy * drag + h * 0.75 * dt
      paper.x += paper.vx * dt
      paper.y += paper.vy * dt
      paper.turn += paper.spin * dt
      paper.life -= dt
    }
    papers = papers.filter((paper) => paper.life > 0 && paper.y < h + 10)
  }

  const draw = (): void => {
    ctx.drawImage(back.canvas, 0, 0, w, h)
    ctx.drawImage(front.canvas, 0, 0, w, h)
    lanterns.forEach(drawLantern)
    for (const { x, y, size, phase } of petals) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(time * 0.8 + phase)
      ctx.fillStyle = 'rgba(255, 214, 208, 0.92)'
      ctx.beginPath()
      ctx.ellipse(0, 0, size, size * (0.35 + 0.3 * Math.abs(Math.sin(time * 1.3 + phase))), 0, 0, TAU)
      ctx.fill()
      ctx.restore()
    }
    greet(ctx, w, h, words, { ink: '#ffe7ad', soft: '#ffd9a0', shadow: 'rgba(90, 0, 8, 0.7)' })
    for (const { x, y, size, turn, colour, life } of papers) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(turn)
      ctx.scale(1, Math.cos(turn * 1.7))
      ctx.globalAlpha = clamp(life * 1.5, 0, 1)
      ctx.fillStyle = colour
      ctx.fillRect(-size, -size * 0.6, size * 2, size * 1.2)
      ctx.restore()
    }
  }

  return {
    resize(width, height, scale) {
      w = width
      h = height
      paint(scale)
      const size = h * 0.2
      lanterns = narrow()
        ? [
            { x: w * 0.55, drop: -h * 0.02, size: size * 0.75, phase: 0 },
            { x: w * 0.93, drop: h * 0.22, size: size * 0.75, phase: 2 },
          ]
        : [
            { x: w * 0.47, drop: h * 0.02, size: size * 0.72, phase: 0.4 },
            { x: w * 0.545, drop: h * 0.2, size, phase: 1.7 },
            { x: w * 0.9, drop: h * 0.3, size, phase: 3.1 },
            { x: w * 0.965, drop: h * 0.42, size: size * 0.72, phase: 4.4 },
          ]
      petals = Array.from({ length: narrow() ? 12 : 26 }, () => ({
        x: between(w * 0.3, w * 1.05),
        y: between(0, h),
        size: between(1.8, 3.4),
        phase: between(0, TAU),
        speed: between(12, 26),
      }))
    },
    frame(dt) {
      step(dt)
      draw()
    },
    still: draw,
    point(x) {
      breezeTarget = x === null ? 0 : (x / w - 0.5) * 2
    },
    press(x, y) {
      for (let i = 0; i < 70; i++) {
        const angle = between(-Math.PI * 0.95, -Math.PI * 0.05)
        const speed = between(0.4, 1.5) * h
        papers.push({
          x, y,
          vx: Math.cos(angle) * speed * 0.8,
          vy: Math.sin(angle) * speed,
          turn: between(0, TAU),
          spin: between(-9, 9),
          size: between(1.6, 3.6),
          colour: PAPERS[i % PAPERS.length],
          life: between(1.6, 3),
        })
      }
      papers = papers.slice(-420)
    },
  }
}
