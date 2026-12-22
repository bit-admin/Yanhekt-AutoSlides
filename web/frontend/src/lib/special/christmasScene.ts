/**
 * Christmas: a snowy valley at night. A train crosses it, the tree's lights
 * twinkle, and the snow settles on the words. The pointer is the wind; a
 * click shakes the snow off the letters.
 */
import { between, clamp, disc, glow, layer, seeded, SERIF, TAU, wash, type Context, type Scene } from './scene'

interface Flake {
  x: number
  y: number
  /** 0.3 far to 1 near: size, speed and brightness. */
  depth: number
  phase: number
}

/** Snow knocked off the letters. */
interface Clump {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
}

interface Bulb {
  x: number
  y: number
  rgb: string
  phase: number
}

const BULBS = ['255, 92, 80', '255, 205, 92', '110, 214, 140', '112, 184, 255']
const CARRIAGES = 4
/** Samples per pixel along the letters' upper edge. */
const FINE = 2

export const createChristmasScene = (ctx: Context, [line]: string[]): Scene => {
  let w = 0
  let h = 0
  let time = 0
  let wind = 6
  let windTarget = 6

  let back: Context
  let front: Context
  let words: Context
  let flakes: Flake[] = []
  let clumps: Clump[] = []
  let bulbs: Bulb[] = []
  let chimneys: { x: number; y: number }[] = []
  let star = { x: 0, y: 0, r: 0 }
  let trainX = 0

  // The words' upper edge, a value per sample: where it is (-1 for a
  // gap), how much snow that slope can hold and how much lies there now.
  let edgeX = 0
  let edge: number[] = []
  let holds: number[] = []
  let snow: number[] = []

  const narrow = (): boolean => w < 620

  const trackY = (x: number): number => h * (0.735 + 0.022 * Math.sin((x / w) * 5.2 + 0.6))

  const ridge = (on: Context, fill: string | CanvasGradient, y: (x: number) => number): void => {
    on.beginPath()
    on.moveTo(0, h)
    for (let x = 0; x <= w + 4; x += 4) on.lineTo(x, y(x))
    on.lineTo(w + 4, h)
    on.closePath()
    on.fillStyle = fill
    on.fill()
  }

  const pine = (on: Context, x: number, y: number, size: number, green: string, white: string): void => {
    on.fillStyle = '#3b2c2a'
    on.fillRect(x - size * 0.035, y - size * 0.1, size * 0.07, size * 0.12)
    for (let tier = 0; tier < 4; tier++) {
      const top = y - size * (0.4 + tier * 0.2)
      const bottom = top + size * 0.33
      const half = size * (0.28 - tier * 0.055)
      const boughs = (reach: number, drop: number): void => {
        on.beginPath()
        on.moveTo(x, top)
        on.quadraticCurveTo(x + half * 0.35 * reach, top + (bottom - top) * 0.6 * drop, x + half * reach, top + (bottom - top) * drop)
        on.quadraticCurveTo(x, top + (bottom - top) * (drop + 0.13), x - half * reach, top + (bottom - top) * drop)
        on.quadraticCurveTo(x - half * 0.35 * reach, top + (bottom - top) * 0.6 * drop, x, top)
        on.fill()
      }
      on.fillStyle = green
      boughs(1, 1)
      on.fillStyle = white
      boughs(0.5, 0.52)
    }
  }

  const house = (on: Context, x: number, y: number, size: number): void => {
    const wall = size * 0.5
    on.fillStyle = '#4b3340'
    on.fillRect(x + size * 0.18, y - wall - size * 0.46, size * 0.13, size * 0.34)
    on.fillStyle = '#5d3f45'
    on.fillRect(x - size * 0.42, y - wall, size * 0.84, wall + 3)
    on.fillStyle = '#eef4fc'
    on.beginPath()
    on.moveTo(x - size * 0.56, y - wall + size * 0.04)
    on.quadraticCurveTo(x - size * 0.12, y - wall - size * 0.36, x, y - wall - size * 0.4)
    on.quadraticCurveTo(x + size * 0.12, y - wall - size * 0.36, x + size * 0.56, y - wall + size * 0.04)
    on.closePath()
    on.fill()
    on.fillRect(x + size * 0.165, y - wall - size * 0.49, size * 0.16, size * 0.05)
    for (const side of [-0.24, 0.1]) {
      const wx = x + size * side
      glow(on, wx + size * 0.07, y - wall * 0.55, size * 0.5, '255, 190, 96', 0.45)
      on.fillStyle = '#ffd98a'
      on.fillRect(wx, y - wall * 0.8, size * 0.15, size * 0.2)
      on.fillStyle = '#5d3f45'
      on.fillRect(wx + size * 0.066, y - wall * 0.8, size * 0.018, size * 0.2)
    }
    chimneys.push({ x: x + size * 0.245, y: y - wall - size * 0.52 })
  }

  const paintBack = (scale: number): void => {
    const random = seeded(25)
    back = layer(w, h, scale)
    back.fillStyle = wash(back, 0, h * 0.8, ['#0a1433', '#1a3160', '#466395', '#a3a9c9'])
    back.fillRect(0, 0, w, h)
    for (let i = 0; i < w / 9; i++) {
      back.fillStyle = `rgba(255, 255, 255, ${0.25 + random() * 0.65})`
      disc(back, random() * w, random() ** 1.5 * h * 0.55, 0.4 + random() * 0.7)
    }
    const moon = narrow() ? { x: w * 0.9, y: h * 0.12, r: h * 0.06 } : { x: w * 0.88, y: h * 0.25, r: h * 0.085 }
    glow(back, moon.x, moon.y, moon.r * 5, '255, 240, 210', 0.34)
    back.fillStyle = '#fff6e2'
    disc(back, moon.x, moon.y, moon.r)
    back.fillStyle = 'rgba(214, 196, 170, 0.35)'
    disc(back, moon.x - moon.r * 0.3, moon.y - moon.r * 0.15, moon.r * 0.24)
    disc(back, moon.x + moon.r * 0.28, moon.y + moon.r * 0.36, moon.r * 0.17)

    ridge(back, wash(back, h * 0.45, h * 0.8, ['#6c84b4', '#8ba0c9']), (x) =>
      h * (0.6 - 0.09 * Math.abs(Math.sin((x / w) * 6.1 + 0.9)) - 0.025 * Math.sin((x / w) * 23)))
    const middle = (x: number): number => h * (0.675 + 0.035 * Math.sin((x / w) * 7.4 + 2.2))
    ridge(back, wash(back, h * 0.62, h * 0.85, ['#a9bcdd', '#c4d2e9']), middle)
    for (let x = 6; x < w; x += 9 + random() * 24) {
      if (random() < 0.68) pine(back, x, middle(x) + 2, h * (0.07 + random() * 0.07), '#3a5a78', '#b9cbe4')
    }
    ridge(back, wash(back, h * 0.7, h, ['#d2deef', '#dfe8f5']), (x) => trackY(x) + 2)
    back.strokeStyle = 'rgba(58, 66, 98, 0.55)'
    back.lineWidth = 1.2
    back.beginPath()
    for (let x = 0; x <= w; x += 4) back.lineTo(x, trackY(x) + 2)
    back.stroke()
  }

  const paintFront = (scale: number): void => {
    const random = seeded(12)
    front = layer(w, h, scale)
    chimneys = []
    const bank = (x: number): number => h * (0.85 + 0.04 * Math.sin((x / w) * 6.6 + 3.9))
    ridge(front, wash(front, h * 0.8, h, ['#f7faff', '#c5d6ec']), bank)

    const homes = narrow() ? [0.36, 0.52] : [0.4, 0.475, 0.545]
    homes.forEach((at, i) => house(front, w * at, bank(w * at) + 4, h * (0.17 + (i % 2) * 0.035)))

    const trees = Math.round(w / 34)
    for (let i = 0; i < trees; i++) {
      const at = random()
      const size = h * (0.16 + random() * 0.16)
      const clear = homes.every((home) => Math.abs(home - at) > 0.045) && Math.abs(at - 0.74) > 0.07
      if (clear) pine(front, at * w, bank(at * w) + 5, size, '#214a4c', '#f4f8fe')
    }

    // The tree, and its lights along the hem of each tier.
    const x = w * 0.74
    const y = bank(x) + 7
    const size = h * (narrow() ? 0.35 : 0.58)
    glow(front, x, y - size * 0.4, size * 0.75, '255, 214, 140', 0.3)
    pine(front, x, y, size, '#1c5a45', 'rgba(244, 248, 254, 0.92)')
    star = { x, y: y - size * 1.02, r: size * 0.062 }
    bulbs = []
    for (let tier = 0; tier < 4; tier++) {
      const half = size * (0.28 - tier * 0.055) * 0.86
      const hem = y - size * (0.4 + tier * 0.2) + size * 0.315
      const count = 6 - tier
      for (let i = 0; i < count; i++) {
        const t = (i / (count - 1)) * 2 - 1
        bulbs.push({
          x: x + t * half,
          y: hem + (1 - t * t) * size * 0.025,
          rgb: BULBS[(i + tier) % BULBS.length],
          phase: random() * TAU,
        })
      }
    }
  }

  const paintWords = (scale: number): void => {
    words = layer(w, h, scale)
    const size = Math.min(w * (narrow() ? 0.125 : 0.082), h * 0.31)
    const x = w * (narrow() ? 0.06 : 0.05)
    const y = h * (narrow() ? 0.4 : 0.44)
    const write = (on: Context): void => {
      on.font = `italic 500 ${size}px ${SERIF}`
      on.fillText(line, x, y)
    }
    words.shadowColor = 'rgba(6, 14, 40, 0.55)'
    words.shadowBlur = size * 0.3 * scale
    words.fillStyle = '#fff4dc'
    write(words)

    // Read the letters' upper edge back from a plain copy.
    const plain = layer(w, h, FINE)
    plain.fillStyle = '#000'
    write(plain)
    edgeX = Math.floor(x)
    const width = Math.min(Math.ceil(plain.measureText(line).width + size * 0.2), Math.floor(w) - edgeX) * FINE
    const height = Math.ceil(y + size * 0.4) * FINE
    const pixels = plain.getImageData(edgeX * FINE, 0, width, height).data
    edge = Array.from({ length: width }, (_, column) => {
      for (let row = 0; row < height; row++) {
        if (pixels[(row * width + column) * 4 + 3] > 110) return row / FINE
      }
      return -1
    })
    const most = size * 0.085
    const level = edge.map((top, i) => {
      if (top < 0) return 0
      const near = [edge[i - 2 * FINE], edge[i + 2 * FINE]].filter((v) => v !== undefined && v >= 0)
      const slope = near.reduce((steepest, v) => Math.max(steepest, Math.abs(v - top)), 0)
      return near.length ? most * clamp(1.15 - slope / 5, 0, 1) : 0
    })
    holds = level.map((_, i) => {
      const around = level.slice(Math.max(0, i - 2 * FINE), i + 2 * FINE + 1)
      return edge[i] < 0 ? 0 : around.reduce((a, b) => a + b, 0) / around.length
    })
    snow = edge.map(() => 0)
  }

  const settle = (x: number, amount: number): void => {
    const reach = 5 * FINE
    for (let i = -reach; i <= reach; i++) {
      const at = Math.round((x - edgeX) * FINE) + i
      if (holds[at]) snow[at] = Math.min(holds[at], snow[at] + amount * (1 - Math.abs(i) / reach))
    }
  }

  const drawSnowOnWords = (): void => {
    ctx.fillStyle = '#ffffff'
    // One outline for each unbroken stretch: along the snow, back along the letter.
    for (let start = 0; start < edge.length; start++) {
      if (snow[start] < 0.15) continue
      let end = start
      while (snow[end + 1] >= 0.15 && Math.abs(edge[end + 1] - edge[end]) < 2) end++
      ctx.beginPath()
      for (let i = start; i <= end; i++) ctx.lineTo(edgeX + i / FINE, edge[i] - snow[i])
      for (let i = end; i >= start; i--) ctx.lineTo(edgeX + i / FINE, edge[i] + 1)
      ctx.fill()
      start = end
    }
  }

  const drawTrain = (): void => {
    const unit = h * 0.075
    const length = unit * 2.05
    for (let car = 0; car <= CARRIAGES; car++) {
      const x = trainX - car * length
      if (x < -length || x > w + length) continue
      ctx.save()
      ctx.translate(x, trackY(x) + 1.5)
      ctx.rotate(Math.atan2(trackY(x + 6) - trackY(x - 6), 12))
      ctx.fillStyle = '#2a2436'
      for (const wheel of [-0.62, -0.2, 0.25, 0.65]) disc(ctx, wheel * unit, -unit * 0.13, unit * 0.14)
      ctx.fillRect(-unit * 1.2, -unit * 0.3, unit * 2.3, unit * 0.12)
      if (car === 0) {
        ctx.fillStyle = '#a92c35'
        ctx.fillRect(-unit * 0.85, -unit * 1.12, unit * 0.68, unit * 0.86)
        ctx.beginPath()
        ctx.roundRect(-unit * 0.3, -unit * 0.86, unit * 1.2, unit * 0.6, [0, unit * 0.28, unit * 0.1, 0])
        ctx.fill()
        ctx.fillStyle = '#2a2436'
        ctx.fillRect(unit * 0.5, -unit * 1.2, unit * 0.2, unit * 0.38)
        ctx.fillRect(-unit * 0.95, -unit * 1.22, unit * 0.88, unit * 0.13)
        ctx.fillStyle = '#ffd98a'
        ctx.fillRect(-unit * 0.68, -unit * 0.96, unit * 0.34, unit * 0.3)
        glow(ctx, unit * 1.3, -unit * 0.55, unit * 1.7, '255, 226, 150', 0.55)
      } else {
        ctx.fillStyle = car % 2 ? '#2d6a55' : '#a92c35'
        ctx.beginPath()
        ctx.roundRect(-unit * 0.95, -unit, unit * 1.86, unit * 0.74, unit * 0.1)
        ctx.fill()
        ctx.fillStyle = '#eef4fc'
        ctx.beginPath()
        ctx.roundRect(-unit * 0.99, -unit * 1.09, unit * 1.94, unit * 0.17, unit * 0.08)
        ctx.fill()
        ctx.fillStyle = '#ffd98a'
        for (let i = 0; i < 4; i++) ctx.fillRect(-unit * 0.76 + i * unit * 0.41, -unit * 0.8, unit * 0.27, unit * 0.26)
      }
      ctx.restore()
    }
    // Steam, left behind along the way.
    for (let puff = 0; puff < 9; puff++) {
      const age = (puff + ((time * 2.4) % 1)) / 9
      const x = trainX + unit * 0.6 - age * unit * 5.5
      ctx.fillStyle = `rgba(240, 244, 252, ${0.5 * (1 - age)})`
      disc(ctx, x, trackY(x) - unit * (1.3 + age * 1.5), unit * (0.14 + age * 0.42))
    }
  }

  const draw = (): void => {
    ctx.drawImage(back.canvas, 0, 0, w, h)
    drawTrain()
    ctx.drawImage(front.canvas, 0, 0, w, h)

    chimneys.forEach((chimney, i) => {
      for (let puff = 0; puff < 5; puff++) {
        const age = (puff + ((time * 0.5 + i * 0.37) % 1)) / 5
        ctx.fillStyle = `rgba(226, 232, 244, ${0.34 * (1 - age)})`
        disc(ctx, chimney.x + age * age * (wind * 0.8) + Math.sin(age * 7 + i) * 1.6, chimney.y - age * h * 0.15, h * (0.007 + age * 0.018))
      }
    })
    for (const bulb of bulbs) {
      const lit = 0.55 + 0.45 * Math.sin(time * 2.1 + bulb.phase)
      glow(ctx, bulb.x, bulb.y, h * 0.036, bulb.rgb, 0.75 * lit)
      ctx.fillStyle = `rgba(${bulb.rgb}, ${0.55 + 0.45 * lit})`
      disc(ctx, bulb.x, bulb.y, h * 0.0085)
    }
    glow(ctx, star.x, star.y, star.r * (4.4 + Math.sin(time * 1.7) * 0.5), '255, 222, 130', 0.8)
    ctx.fillStyle = '#fff0b8'
    ctx.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? star.r * 0.45 : star.r
      ctx.lineTo(star.x + Math.sin((i * Math.PI) / 5) * r, star.y - Math.cos((i * Math.PI) / 5) * r)
    }
    ctx.fill()

    const flurry = (near: boolean): void => {
      for (const flake of flakes) {
        if (flake.depth > 0.75 !== near) continue
        ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + flake.depth * 0.6})`
        disc(ctx, flake.x, flake.y, flake.depth * 2.1)
      }
    }
    flurry(false)
    ctx.drawImage(words.canvas, 0, 0, w, h)
    drawSnowOnWords()
    flurry(true)
    for (const clump of clumps) {
      ctx.fillStyle = `rgba(255, 255, 255, ${clamp(clump.life, 0, 1)})`
      disc(ctx, clump.x, clump.y, clump.r)
    }
  }

  const step = (dt: number): void => {
    time += dt
    wind += (windTarget - wind) * Math.min(1, dt * 1.5)
    trainX += dt * w * 0.035
    // Out of sight for a while before it comes round again.
    if (trainX > w * 1.25 + h) trainX = -h * 0.1

    for (const flake of flakes) {
      const before = flake.y
      flake.y += dt * (12 + flake.depth * 34)
      flake.x += dt * (wind * flake.depth + Math.sin(time * 0.9 + flake.phase) * 9)
      const column = Math.round((flake.x - edgeX) * FINE)
      const top = edge[column]
      if (flake.depth > 0.5 && top >= 0 && holds[column] > 0 && before < top && flake.y >= top - snow[column]) {
        settle(flake.x, flake.depth * 1.3)
        flake.y = h + 9
      }
      if (flake.y > h + 4) {
        flake.y = -4
        flake.x = between(0, w)
      }
      if (flake.x < -6) flake.x = w + 5
      else if (flake.x > w + 6) flake.x = -5
    }
    for (const clump of clumps) {
      clump.vy += dt * 220
      clump.x += clump.vx * dt
      clump.y += clump.vy * dt
      clump.life -= dt * 1.1
    }
    clumps = clumps.filter((clump) => clump.life > 0)
  }

  return {
    resize(width, height, scale) {
      const first = w === 0
      w = width
      h = height
      paintBack(scale)
      paintFront(scale)
      paintWords(scale)
      const count = clamp(Math.round((w * h) / 1500), 60, 260)
      flakes = Array.from({ length: count }, () => ({
        x: between(0, w),
        y: between(-4, h),
        depth: between(0.3, 1),
        phase: between(0, TAU),
      }))
      if (first) trainX = w * 0.3
    },
    frame(dt) {
      step(dt)
      draw()
    },
    still() {
      snow = holds.map((most) => most)
      trainX = w * 0.3
      draw()
    },
    point(x) {
      windTarget = x === null ? 6 : (x / w - 0.5) * 110
    },
    press() {
      snow.forEach((depth, i) => {
        if (depth > 0.6 && i % (2 * FINE) === 0) {
          clumps.push({
            x: edgeX + i / FINE,
            y: edge[i] - depth / 2,
            vx: between(-34, 34) + wind,
            vy: between(-70, -10),
            r: between(0.7, 0.8 + depth * 0.4),
            life: between(0.7, 1.3),
          })
        }
        snow[i] = 0
      })
    },
  }
}
