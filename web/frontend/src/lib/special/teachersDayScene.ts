/**
 * Teachers' Day: a blackboard that fills itself in, words first, then a
 * lesson's worth of drawings. A click chalks a small doodle where it lands.
 */
import { between, clamp, layer, NARROW, seeded, SERIF, TAU, wash, type Context, type Scene } from './scene'

type Point = [number, number]

/** One thing on the board: starts at `from`, takes `time` seconds. */
interface Chalked {
  from: number
  time: number
  draw(on: Context, done: number): void
}

const HAND = "'Bradley Hand', 'Chalkboard SE', 'Segoe Print', 'Comic Sans MS', " + SERIF
const KAI = "'Kaiti SC', KaiTi, STKaiti, 'Noto Serif CJK SC', serif"
const WHITE = '#f3f1e7'
const TINTS = [WHITE, '#ffe38f', '#ffb3b8', '#a9dcf5', '#bfe8b4']

/** The first `done` of a line, by length, so the chalk keeps one pace. */
const trace = (on: Context, points: Point[], done: number): Point => {
  let left = done * points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0)
  let tip = points[0]
  on.beginPath()
  on.moveTo(...tip)
  for (let i = 1; i < points.length && left > 0; i++) {
    const [x, y] = points[i]
    const length = Math.hypot(x - tip[0], y - tip[1])
    const t = length ? Math.min(1, left / length) : 1
    tip = [tip[0] + (x - tip[0]) * t, tip[1] + (y - tip[1]) * t]
    on.lineTo(...tip)
    left -= length
  }
  on.stroke()
  return tip
}

const curve = (count: number, at: (t: number) => Point): Point[] =>
  Array.from({ length: count + 1 }, (_, i) => at(i / count))

const DOODLES: ((t: number) => Point)[] = [
  // A heart, a star, a flower and a smile's face.
  (t) => {
    const a = t * TAU
    return [0.06 * 16 * Math.sin(a) ** 3, -0.06 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]
  },
  (t) => {
    const corner = Math.min(4, Math.floor(t * 5))
    const part = t * 5 - corner
    const point = (i: number): Point => [Math.sin((i * 2 * TAU) / 5), -Math.cos((i * 2 * TAU) / 5)]
    const [ax, ay] = point(corner)
    const [bx, by] = point(corner + 1)
    return [ax + (bx - ax) * part, ay + (by - ay) * part]
  },
  (t) => {
    const r = 0.55 + 0.42 * Math.cos(t * TAU * 6)
    return [Math.sin(t * TAU) * r, -Math.cos(t * TAU) * r]
  },
]

export const createTeachersDayScene = (ctx: Context, [chinese, english]: string[]): Scene => {
  let w = 0
  let h = 0
  let time = 0
  let scaleNow = 1
  let board: Context
  let chalk: Context
  let grain: Context
  let lesson: Chalked[] = []
  let doodles: Chalked[] = []
  let doodled = 0
  let dust: { x: number; y: number; vy: number; life: number }[] = []
  /** Where chalk touches the board now. */
  let tips: Point[] = []

  const narrow = (): boolean => w < NARROW

  const written = (text: string, font: string, x: number, y: number, size: number, colour: string, from: number, seconds: number): Chalked => {
    const width = (() => {
      ctx.save()
      ctx.font = font
      const measured = ctx.measureText(text).width
      ctx.restore()
      return measured
    })()
    return {
      from,
      time: seconds,
      draw(on, done) {
        on.save()
        on.beginPath()
        on.rect(x - size, y - size * 1.2, size + (width + size * 0.2) * done, size * 1.8)
        on.clip()
        on.font = font
        on.fillStyle = colour
        on.fillText(text, x, y)
        on.restore()
        if (done < 1) tips.push([x + width * done, y - size * (0.35 + 0.3 * Math.sin(done * 60))])
      },
    }
  }

  const drawn = (lines: Point[][], colour: string, thick: number, from: number, seconds: number): Chalked => ({
    from,
    time: seconds,
    draw(on, done) {
      on.strokeStyle = colour
      on.lineWidth = thick
      on.lineCap = 'round'
      on.lineJoin = 'round'
      lines.forEach((points, i) => {
        const part = clamp(done * lines.length - i, 0, 1)
        if (part === 0) return
        const tip = trace(on, points, part)
        if (part < 1) tips.push(tip)
      })
    },
  })

  const planLesson = (): void => {
    const thin = Math.max(1.1, h * 0.0065)
    const big = Math.min(w * (narrow() ? 0.115 : 0.072), h * 0.26)
    const x = w * (narrow() ? 0.07 : 0.055)
    const y = h * 0.42
    lesson = [
      written(chinese, `${big}px ${KAI}`, x, y, big, WHITE, 0.4, 2.2),
      written(english, `${big * 0.5}px ${HAND}`, x + big * 0.05, y + big * 0.82, big * 0.5, '#ffe38f', 2.8, 1.5),
      drawn([curve(24, (t) => [x + t * big * 4.6, y + big * 1.08 + Math.sin(t * 9) * big * 0.03])], '#ffb3b8', thin * 1.3, 4.4, 0.7),
    ]
    if (narrow()) {
      const s = h * 0.13
      const wave = curve(40, (t) => [w * 0.68 + t * w * 0.24, h * 0.78 - Math.sin(t * TAU * 1.5) * s * 0.6])
      lesson.push(
        drawn([[[w * 0.66, h * 0.78], [w * 0.94, h * 0.78]], [[w * 0.68, h * 0.64], [w * 0.68, h * 0.89]]], WHITE, thin, 5.2, 0.8),
        drawn([wave], '#a9dcf5', thin * 1.4, 6, 1.2),
        written('a² + b² = c²', `${h * 0.1}px ${HAND}`, x, h * 0.83, h * 0.1, '#bfe8b4', 7.2, 1.3),
      )
      return
    }

    const u = h * 0.1
    // A right triangle and its theorem.
    const tri = { x: w * 0.47, y: h * 0.46 }
    lesson.push(
      drawn([
        [[tri.x, tri.y], [tri.x, tri.y - u * 2.3], [tri.x + u * 3, tri.y], [tri.x, tri.y]],
        [[tri.x, tri.y - u * 0.35], [tri.x + u * 0.35, tri.y - u * 0.35], [tri.x + u * 0.35, tri.y]],
      ], WHITE, thin * 1.2, 5.1, 1.3),
      written('a² + b² = c²', `${u * 0.95}px ${HAND}`, tri.x - u * 0.2, tri.y + u * 1.25, u, '#bfe8b4', 6.4, 1.1),
    )
    // Axes, a sine and its tangent.
    const plot = { x: w * 0.68, y: h * 0.34, wide: u * 5, tall: u * 1.6 }
    lesson.push(
      drawn([
        [[plot.x - u * 0.4, plot.y], [plot.x + plot.wide, plot.y], [plot.x + plot.wide - u * 0.25, plot.y - u * 0.16]],
        [[plot.x, plot.y + plot.tall], [plot.x, plot.y - plot.tall], [plot.x - u * 0.15, plot.y - plot.tall + u * 0.25]],
      ], WHITE, thin, 7.5, 1),
      drawn([curve(60, (t) => [plot.x + t * plot.wide * 0.9, plot.y - Math.sin(t * TAU * 1.5) * plot.tall * 0.72])], '#a9dcf5', thin * 1.5, 8.5, 1.3),
      written('y = sin x', `${u * 0.75}px ${HAND}`, plot.x + plot.wide * 0.68, plot.y - plot.tall * 0.86, u * 0.75, '#a9dcf5', 9.8, 0.7),
    )
    lesson.push(
      written('∫ eˣ dx = eˣ + C', `${u * 1.05}px ${HAND}`, w * 0.67, h * 0.74, u * 1.1, '#ffe38f', 10.6, 1.5),
      written('E = mc²', `${u * 1.05}px ${HAND}`, w * 0.055, h * 0.855, u * 1.1, '#a9dcf5', 12.2, 0.9),
    )
    // An apple for the desk.
    const apple = { x: w * 0.93, y: h * 0.68, r: u * 0.95 }
    lesson.push(
      drawn([
        curve(50, (t) => {
          const a = t * TAU - Math.PI / 2
          const dent = 1 - 0.28 * Math.exp(-((Math.abs(a + Math.PI / 2) % TAU) ** 2) * 5) - 0.28 * Math.exp(-((TAU - t * TAU) ** 2) * 5)
          return [apple.x + Math.cos(a) * apple.r * 1.04, apple.y + Math.sin(a) * apple.r * dent]
        }),
      ], '#ffb3b8', thin * 1.6, 13.2, 0.9),
      drawn([
        [[apple.x, apple.y - apple.r * 0.7], [apple.x + u * 0.08, apple.y - apple.r * 1.3]],
        curve(16, (t) => [apple.x + u * 0.08 + Math.sin(t * Math.PI) * u * 0.18 + t * u * 0.6, apple.y - apple.r * 1.1 - Math.sin(t * TAU) * u * 0.18 - t * u * 0.2]),
      ], '#bfe8b4', thin * 1.4, 14.1, 0.6),
    )
  }

  const paintBoard = (scale: number): void => {
    const random = seeded(910)
    const frame = Math.max(6, h * 0.035)
    board = layer(w, h, scale)
    board.fillStyle = wash(board, 0, h, ['#24503f', '#1f4738', '#1a3d31'])
    board.fillRect(0, 0, w, h)
    // Yesterday's lesson, wiped.
    for (let i = 0; i < 16; i++) {
      board.save()
      board.translate(random() * w, random() * h)
      board.rotate((random() - 0.5) * 0.5)
      board.fillStyle = `rgba(232, 240, 232, ${0.012 + random() * 0.022})`
      board.beginPath()
      board.roundRect(-h * 0.7, -h * 0.09, h * 1.4, h * 0.18, h * 0.05)
      board.fill()
      board.restore()
    }
    const wood = wash(board, 0, h, ['#9a6a3c', '#b98350', '#8a5c32'])
    board.fillStyle = wood
    board.fillRect(0, 0, w, frame)
    board.fillRect(0, 0, frame, h)
    board.fillRect(w - frame, 0, frame, h)
    board.fillRect(0, h - frame * 1.7, w, frame * 1.7)
    board.fillStyle = 'rgba(0, 0, 0, 0.28)'
    board.fillRect(frame, frame, w - frame * 2, 1.5)
    board.fillRect(frame, frame, 1.5, h - frame * 2.7)
    board.fillStyle = 'rgba(255, 232, 196, 0.35)'
    board.fillRect(0, h - frame * 1.7, w, 1.4)
    // Chalk and an eraser on the ledge.
    const ledge = h - frame * 1.7
    ;['#f6f4ec', '#ffe38f', '#ffb3b8'].forEach((colour, i) => {
      board.fillStyle = colour
      board.beginPath()
      board.roundRect(w * 0.5 + i * h * 0.12, ledge - h * 0.016, h * 0.085, h * 0.022, h * 0.008)
      board.fill()
    })
    board.fillStyle = '#5b3a20'
    board.beginPath()
    board.roundRect(w * 0.5 - h * 0.3, ledge - h * 0.045, h * 0.2, h * 0.032, 3)
    board.fill()
    board.fillStyle = '#d9d4c5'
    board.fillRect(w * 0.5 - h * 0.295, ledge - h * 0.014, h * 0.19, h * 0.02)

    // The board's tooth, which chalk skips over.
    grain = layer(w, h, scale)
    for (let i = 0; i < (w * h) / 5; i++) {
      grain.fillStyle = `rgba(0, 0, 0, ${0.25 + random() * 0.65})`
      const size = 0.4 + random() * 0.75
      grain.fillRect(random() * w, random() * h, size * 1.5, size)
    }
    chalk = layer(w, h, scale)
  }

  const draw = (): void => {
    ctx.drawImage(board.canvas, 0, 0, w, h)
    tips = []
    chalk.clearRect(0, 0, w, h)
    for (const mark of [...lesson, ...doodles]) {
      const done = clamp((time - mark.from) / mark.time, 0, 1)
      if (done > 0) mark.draw(chalk, done)
    }
    chalk.globalCompositeOperation = 'destination-out'
    chalk.drawImage(grain.canvas, 0, 0, w, h)
    chalk.globalCompositeOperation = 'source-over'
    ctx.drawImage(chalk.canvas, 0, 0, w, h)
    ctx.fillStyle = 'rgba(243, 241, 231, 0.75)'
    for (const speck of dust) {
      ctx.globalAlpha = clamp(speck.life, 0, 1) * 0.8
      ctx.fillRect(speck.x, speck.y, 1.2, 1.2)
    }
    ctx.globalAlpha = 1
    for (const [x, y] of tips) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(0.7)
      ctx.fillStyle = '#fbfaf3'
      ctx.beginPath()
      ctx.roundRect(0, -h * 0.012, h * 0.1, h * 0.024, h * 0.008)
      ctx.fill()
      ctx.restore()
    }
  }

  return {
    resize(width, height, scale) {
      w = width
      h = height
      scaleNow = scale
      paintBoard(scaleNow)
      planLesson()
      doodles = []
    },
    frame(dt) {
      time += dt
      for (const [x, y] of tips) {
        if (Math.random() < dt * 40) dust.push({ x: x + between(-2, 2), y, vy: between(8, 22), life: between(0.6, 1.3) })
      }
      for (const speck of dust) {
        speck.y += speck.vy * dt
        speck.life -= dt
      }
      dust = dust.filter((speck) => speck.life > 0)
      draw()
    },
    still() {
      time = 60
      draw()
    },
    press(x, y) {
      const r = h * between(0.05, 0.075)
      const shape = DOODLES[doodled % DOODLES.length]
      const colour = TINTS[(doodled + 1) % TINTS.length]
      doodled++
      doodles.push(drawn([curve(48, (t) => {
        const [dx, dy] = shape(t)
        return [x + dx * r, y + dy * r]
      })], colour, Math.max(1.4, h * 0.009), time, 0.8))
      doodles = doodles.slice(-24)
    },
  }
}
