/**
 * Mid-Autumn: the full moon rises over a lotus lake, with the jade rabbit on
 * it, and osmanthus drifts by. A click sets a sky lantern free.
 */
import { between, clamp, disc, glow, greet, hall, layer, NARROW, seeded, TAU, wash, type Context, type Scene } from './scene'

interface SkyLantern {
  x: number
  y: number
  size: number
  phase: number
  speed: number
}

const SHORE = 0.76
/** Seconds the moon takes to rise. */
const RISE = 5

export const createMidAutumnScene = (ctx: Context, words: string[]): Scene => {
  let w = 0
  let h = 0
  let time = 0
  let back: Context
  let moon: Context
  let front: Context
  let lamp: Context
  let clouds: { x: number; y: number; size: number; speed: number; alpha: number }[] = []
  let flowers: { x: number; y: number; phase: number; speed: number; size: number }[] = []
  let sky: SkyLantern[] = []

  const narrow = (): boolean => w < NARROW
  const radius = (): number => h * (narrow() ? 0.24 : 0.33)

  const paintMoon = (scale: number): void => {
    // 200 across, the disc 100 wide in its middle.
    moon = layer(200, 200, scale * Math.max(1, radius() / 50))
    glow(moon, 100, 100, 100, '255, 236, 180', 0.55)
    moon.fillStyle = wash(moon, 50, 150, ['#fffbe9', '#ffedbd'])
    disc(moon, 100, 100, 50)
    moon.save()
    moon.beginPath()
    moon.arc(100, 100, 50, 0, TAU)
    moon.clip()
    moon.fillStyle = 'rgba(226, 192, 122, 0.3)'
    for (const [x, y, r] of [[74, 78, 13], [86, 66, 8], [127, 74, 10], [70, 104, 8], [134, 112, 11], [118, 134, 8]]) {
      disc(moon, x, y, r)
    }
    // The rabbit, sitting under its osmanthus.
    moon.fillStyle = 'rgba(176, 132, 66, 0.62)'
    moon.beginPath()
    moon.ellipse(101, 118, 14, 11.5, -0.25, 0, TAU)
    moon.fill()
    disc(moon, 113.5, 104.5, 7.4)
    disc(moon, 87.5, 122, 3.8)
    for (const [x, tilt] of [[110.5, -0.38], [115.5, -0.08]]) {
      moon.beginPath()
      moon.ellipse(x, 91.5, 2.6, 9.5, tilt, 0, TAU)
      moon.fill()
    }
    moon.beginPath()
    moon.ellipse(107, 128.5, 9, 2.8, 0, 0, TAU)
    moon.fill()
    moon.restore()
  }

  const leaf = (on: Context, x: number, y: number, r: number, dark: boolean): void => {
    on.fillStyle = dark ? '#0b2a33' : '#11404a'
    on.beginPath()
    on.ellipse(x, y, r, r * 0.27, 0, 0.18, TAU - 0.18)
    on.lineTo(x + r * 0.1, y)
    on.closePath()
    on.fill()
    on.strokeStyle = 'rgba(190, 226, 206, 0.22)'
    on.lineWidth = 0.8
    on.stroke()
  }

  const lotus = (on: Context, x: number, y: number, r: number): void => {
    for (const [spread, tint] of [[1, '#c9708c'], [0.62, '#e79aae'], [0.24, '#fbd0d6']] as const) {
      for (const side of [-1, 1]) {
        on.fillStyle = tint
        on.beginPath()
        on.moveTo(x, y)
        on.quadraticCurveTo(x + side * r * (spread + 0.25), y - r * 0.35, x + side * r * spread, y - r * (1.25 - spread * 0.55))
        on.quadraticCurveTo(x + side * r * (spread * 0.35 - 0.1), y - r * 0.7, x, y)
        on.fill()
      }
    }
  }

  const paint = (scale: number): void => {
    const random = seeded(815)
    const shore = h * SHORE
    back = layer(w, h, scale)
    back.fillStyle = wash(back, 0, shore, ['#071a33', '#0e3352', '#1f5a72', '#6f9a93'])
    back.fillRect(0, 0, w, shore)
    for (let i = 0; i < w / 14; i++) {
      back.fillStyle = `rgba(255, 255, 255, ${0.15 + random() * 0.5})`
      disc(back, random() * w, random() ** 1.4 * h * 0.5, 0.35 + random() * 0.6)
    }
    const hills = (base: number, rise: number, offset: number, fill: string): void => {
      back.beginPath()
      back.moveTo(0, shore)
      for (let x = 0; x <= w; x += 3) {
        back.lineTo(x, h * (base - rise * (0.5 + 0.5 * Math.sin((x / w) * 7 + offset)) - 0.012 * Math.sin((x / w) * 31 + offset)))
      }
      back.lineTo(w, shore)
      back.fillStyle = fill
      back.fill()
    }
    hills(0.74, 0.11, 0.4, '#2a5f70')
    hills(0.76, 0.07, 2.6, '#1a4a5c')
    back.fillStyle = wash(back, shore, h, ['#2b6b78', '#123f52', '#08243a'])
    back.fillRect(0, shore, w, h - shore)

    front = layer(w, h, scale)
    const house = { x: w * (narrow() ? 0.4 : 0.52), y: h * 0.775, size: h * (narrow() ? 0.15 : 0.2) }
    hall(front, house.x, house.y, house.size, '#0d2c3d', '#081f2e')
    front.fillStyle = '#ffce7a'
    for (const at of [-0.3, -0.1, 0.1, 0.3]) {
      front.fillRect(house.x + (at - 0.05) * house.size, house.y - house.size * 0.27, house.size * 0.1, house.size * 0.18)
    }
    glow(front, house.x, house.y - house.size * 0.15, house.size * 0.8, '255, 196, 104', 0.35)
    front.fillStyle = '#081f2e'
    front.beginPath()
    front.ellipse(house.x, house.y + h * 0.004, house.size * 1.25, h * 0.017, 0, 0, TAU)
    front.fill()

    const pads = Math.round(w / 34)
    for (let i = 0; i < pads; i++) {
      const at = random()
      // Thick at both ends, open under the moon.
      const x = (at < 0.55 ? (at / 0.55) ** 1.3 * 0.48 : 0.9 + ((at - 0.55) / 0.45) * 0.12) * w
      const near = random()
      leaf(front, x, h * (0.87 + near * 0.12), h * (0.045 + near * 0.06), i % 3 === 0)
      if (i % 5 === 1) lotus(front, x + h * 0.03, h * (0.87 + near * 0.1), h * 0.055)
    }

    // An osmanthus bough from the top right.
    const reach = h * (narrow() ? 0.42 : 0.75)
    front.strokeStyle = '#06131f'
    front.lineCap = 'round'
    const twig = (points: [number, number][], thick: number): void => {
      front.lineWidth = thick
      front.beginPath()
      points.forEach(([x, y]) => front.lineTo(w + 4 - x * reach, y * reach))
      front.stroke()
    }
    twig([[0, 0.1], [0.24, 0.13], [0.44, 0.08], [0.62, 0.14]], h * 0.014)
    twig([[0.24, 0.13], [0.36, 0.25], [0.46, 0.28]], h * 0.009)
    for (let i = 0; i < 26; i++) {
      const at = random()
      const low = i % 3 === 0
      const x = w - (low ? 0.24 + at * 0.24 : at * 0.66) * reach
      const y = (low ? 0.14 + at * 0.15 : 0.1 + Math.sin(at * 6) * 0.03) * reach
      front.fillStyle = i % 2 ? '#123c3a' : '#0c2c30'
      front.beginPath()
      front.ellipse(x, y, h * 0.032, h * 0.011, random() * TAU, 0, TAU)
      front.fill()
      front.fillStyle = i % 2 ? '#ffd166' : '#ffbe45'
      for (let j = 0; j < 5; j++) disc(front, x + (random() - 0.5) * h * 0.04, y + (random() - 0.3) * h * 0.035, h * 0.0062)
    }

    // A sky lantern, 60 by 80, its flame at the foot.
    lamp = layer(120, 140, scale)
    glow(lamp, 60, 76, 60, '255, 168, 72', 0.5)
    lamp.fillStyle = wash(lamp, 34, 106, ['#e8803a', '#ffb54f', '#fff0b0'])
    lamp.beginPath()
    lamp.moveTo(38, 104)
    lamp.quadraticCurveTo(22, 40, 48, 34)
    lamp.lineTo(72, 34)
    lamp.quadraticCurveTo(98, 40, 82, 104)
    lamp.closePath()
    lamp.fill()
    lamp.fillStyle = 'rgba(140, 60, 20, 0.7)'
    lamp.fillRect(38, 103, 44, 3)
  }

  const moonAt = (): { x: number; y: number } => {
    const risen = 1 - (1 - clamp(time / RISE, 0, 1)) ** 3
    return { x: w * (narrow() ? 0.78 : 0.755), y: h * (0.88 - 0.46 * risen) }
  }

  const step = (dt: number): void => {
    time += dt
    for (const cloud of clouds) {
      cloud.x += cloud.speed * dt
      if (cloud.x > w + cloud.size * 3) cloud.x = -cloud.size * 3
    }
    for (const flower of flowers) {
      flower.y += flower.speed * dt
      flower.x += (Math.sin(time * 0.8 + flower.phase) * 10 - 12) * dt
      if (flower.y > h) {
        flower.y = -4
        flower.x = between(w * 0.35, w * 1.1)
      }
    }
    for (const lantern of sky) {
      lantern.y -= lantern.speed * dt
      lantern.x += Math.sin(time * 0.5 + lantern.phase) * 5 * dt
    }
    sky = sky.filter((lantern) => lantern.y > -lantern.size * 2)
    // Always a few in the sky.
    if (sky.length < (narrow() ? 3 : 6)) release(between(0.4, 0.96) * w, h * SHORE)
  }

  const release = (x: number, y: number, size = h * between(0.05, 0.1)): void => {
    sky.push({ x, y, size, phase: between(0, TAU), speed: size * between(0.45, 0.7) })
  }

  const draw = (): void => {
    const shore = h * SHORE
    ctx.drawImage(back.canvas, 0, 0, w, h)
    const { x, y } = moonAt()
    const r = radius()
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, w, shore)
    ctx.clip()
    ctx.drawImage(moon.canvas, x - r * 2, y - r * 2, r * 4, r * 4)
    for (const cloud of clouds) {
      ctx.fillStyle = `rgba(214, 232, 232, ${cloud.alpha})`
      for (const [dx, dy, half] of [[0, 0, 2.4], [-0.7, -0.24, 1.3], [0.9, 0.24, 1.5]]) {
        ctx.beginPath()
        ctx.roundRect(cloud.x + (dx - half) * cloud.size, cloud.y + dy * cloud.size, half * 2 * cloud.size, cloud.size * 0.2, cloud.size * 0.1)
        ctx.fill()
      }
    }
    ctx.restore()

    // The moon's road on the water.
    const height = clamp((shore - (y - r)) / (r * 2), 0, 1)
    for (let row = 0; row < 16; row++) {
      const down = row / 15
      const half = r * (0.25 + down * 0.75) * (0.75 + 0.25 * Math.sin(time * 1.7 + row * 1.9)) * height
      ctx.fillStyle = `rgba(255, 236, 184, ${0.62 - down * 0.4})`
      ctx.beginPath()
      ctx.ellipse(x + Math.sin(time * 1.1 + row * 2.3) * r * 0.08, shore + h * 0.008 + down * (h - shore) * 0.92, half, h * 0.0045 + down * h * 0.003, 0, 0, TAU)
      ctx.fill()
    }
    for (const lantern of sky) {
      const unit = lantern.size / 60
      ctx.globalAlpha = 0.85 + 0.15 * Math.sin(time * 3 + lantern.phase)
      ctx.drawImage(lamp.canvas, lantern.x - 60 * unit, lantern.y - 70 * unit, 120 * unit, 140 * unit)
    }
    ctx.globalAlpha = 1
    ctx.drawImage(front.canvas, 0, 0, w, h)
    for (const flower of flowers) {
      ctx.fillStyle = '#ffd166'
      for (let i = 0; i < 4; i++) {
        const a = time * 0.7 + flower.phase + (i / 4) * TAU
        disc(ctx, flower.x + Math.cos(a) * flower.size * 0.6, flower.y + Math.sin(a) * flower.size * 0.6, flower.size * 0.5)
      }
    }
    greet(ctx, w, h, words, { ink: '#fff3cf', soft: '#dcebe4', shadow: 'rgba(3, 14, 30, 0.75)', lift: 0.4 })
  }

  return {
    resize(width, height, scale) {
      w = width
      h = height
      paintMoon(scale)
      paint(scale)
      clouds = Array.from({ length: narrow() ? 3 : 5 }, (_, i) => ({
        x: w * (0.42 + i * 0.17),
        y: h * [0.56, 0.3, 0.62, 0.46, 0.18][i],
        size: h * between(0.09, 0.15),
        speed: between(2, 5),
        alpha: between(0.16, 0.34),
      }))
      flowers = Array.from({ length: narrow() ? 12 : 28 }, () => ({
        x: between(w * 0.35, w * 1.05),
        y: between(0, h),
        phase: between(0, TAU),
        speed: between(9, 20),
        size: between(1.3, 2.4),
      }))
      sky = []
      for (let i = 0; i < (narrow() ? 3 : 6); i++) release(between(0.42, 0.96) * w, between(0.1, 0.65) * h)
    },
    frame(dt) {
      step(dt)
      draw()
    },
    still() {
      time = RISE
      draw()
    },
    press(x, y) {
      if (sky.length < 40) release(x, y, h * between(0.09, 0.12))
    },
  }
}
