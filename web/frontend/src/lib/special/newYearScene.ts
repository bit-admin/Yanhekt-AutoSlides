/**
 * New year: fireworks over Beijing's skyline and the water before it. The old
 * year dims as the first shell climbs, and its burst lights the new one. Every
 * few shells one bursts into the year itself. A click sends one up; on the
 * stroke of midnight they all go.
 */
import { between, clamp, disc, glow, layer, seeded, SERIF, TAU, wash, type Context, type Scene } from './scene'

type Burst = 'peony' | 'ring' | 'willow' | 'year'

interface Shell {
  x: number
  y: number
  toY: number
  speed: number
  burst: Burst
  rgb: string
}

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  rgb: string
  gravity: number
  size: number
  /** A spark of the year's digits flies here and holds before it falls. */
  home?: { x: number; y: number }
}

const COLOURS = ['255, 176, 50', '255, 72, 58', '56, 150, 255', '160, 88, 255', '46, 214, 130', '255, 82, 160']
const GOLD = '255, 214, 130'
/** Seconds the digits hold. */
const HOLD = 1.9
const SHORE = 0.8
const MAX_SPARKS = 1400
/** Trails fade in steps this long: a smaller one rounds to nothing on faint pixels and leaves ghosts. */
const FADE_STEP = 0.05

export const createNewYearScene = (ctx: Context, [farewell, hello]: string[], midnight: Date): Scene => {
  // The year to write in the sky.
  const year = hello.replace(/\D/g, '')

  let w = 0
  let h = 0
  let time = 0
  let untilNext = 0.9
  let unfaded = 0
  let launched = 0
  /** 0 before the first burst, 1 once the new year is lit. */
  let dawn = 0
  let dawning = false
  let struck = Date.now() >= midnight.getTime()

  let sky: Context
  let city: Context
  let trails: Context
  let digits: { x: number; y: number }[] = []
  let shells: Shell[] = []
  let sparks: Spark[] = []
  let flashes: { x: number; y: number; rgb: string; age: number }[] = []

  const narrow = (): boolean => w < 620

  const paintSky = (scale: number): void => {
    const random = seeded(2027)
    sky = layer(w, h, scale)
    sky.fillStyle = wash(sky, 0, h * SHORE, ['#060817', '#10163a', '#2c2356', '#6b3a62'])
    sky.fillRect(0, 0, w, h)
    for (let i = 0; i < w / 12; i++) {
      sky.fillStyle = `rgba(255, 255, 255, ${0.2 + random() * 0.55})`
      disc(sky, random() * w, random() ** 1.4 * h * 0.6, 0.35 + random() * 0.6)
    }
  }

  const paintCity = (scale: number): void => {
    const random = seeded(8)
    city = layer(w, h, scale)
    const ground = h * SHORE
    const u = h / 100

    const block = (x: number, width: number, height: number, tone: string): void => {
      city.fillStyle = tone
      city.fillRect(x, ground - height, width, height)
      for (let wx = x + 1.6 * u; wx < x + width - 1.6 * u; wx += 2.1 * u) {
        for (let wy = ground - height + 2 * u; wy < ground - 2 * u; wy += 2.7 * u) {
          if (random() < 0.3) {
            city.fillStyle = `rgba(255, ${200 + Math.round(random() * 40)}, 140, ${0.25 + random() * 0.5})`
            city.fillRect(wx, wy, 0.95 * u, 1.1 * u)
          }
        }
      }
    }
    for (let x = -4 * u; x < w; x += (5 + random() * 5) * u) block(x, (6 + random() * 7) * u, (5 + random() * 13) * u, '#231d45')
    for (let x = -2 * u; x < w; x += (7 + random() * 9) * u) block(x, (5 + random() * 7) * u, (4 + random() * 9) * u, '#17132f')

    const ink = '#0f0c22'
    const shape = (points: [number, number][], x: number, scaleBy = 1): void => {
      city.beginPath()
      points.forEach(([px, py]) => city.lineTo(x + px * u * scaleBy, ground - py * u * scaleBy))
      city.closePath()
      city.fill()
    }
    const lights = (x: number, y: number, rgb: string): void => {
      glow(city, x, y, 2.6 * u, rgb, 0.9)
      city.fillStyle = `rgb(${rgb})`
      disc(city, x, y, 0.45 * u)
    }

    // China Zun: a waisted tower that flares to its crown.
    const zun = w * (narrow() ? 0.73 : 0.6)
    city.fillStyle = ink
    city.beginPath()
    city.moveTo(zun - 4.6 * u, ground)
    city.quadraticCurveTo(zun - 2.6 * u, ground - 24 * u, zun - 4.2 * u, ground - 43 * u)
    city.lineTo(zun + 4.2 * u, ground - 43 * u)
    city.quadraticCurveTo(zun + 2.6 * u, ground - 24 * u, zun + 4.6 * u, ground)
    city.fill()
    city.strokeStyle = `rgba(${GOLD}, 0.42)`
    city.lineWidth = 0.35 * u
    for (let stripe = -2; stripe <= 2; stripe++) {
      city.beginPath()
      city.moveTo(zun + stripe * 1.6 * u, ground - 1 * u)
      city.quadraticCurveTo(zun + stripe * 0.95 * u, ground - 24 * u, zun + stripe * 1.55 * u, ground - 42 * u)
      city.stroke()
    }

    // CCTV Headquarters: two leaning legs joined by the overhang.
    const cctv = w * (narrow() ? 0.89 : 0.7)
    city.fillStyle = ink
    shape([[-8, 0], [-5.6, 27], [8, 23.5], [9.4, 0], [4.4, 0], [4, 14.5], [-1.4, 16.5], [-2.2, 0]], cctv)
    city.strokeStyle = 'rgba(150, 190, 255, 0.3)'
    city.lineWidth = 0.25 * u
    for (let i = 0; i < 5; i++) {
      city.beginPath()
      city.moveTo(cctv + (-6.9 + i * 0.25) * u, ground - (3 + i * 4.6) * u)
      city.lineTo(cctv + (-2.7 + i * 0.2) * u, ground - (6 + i * 4.2) * u)
      city.stroke()
    }

    // The Central Radio & TV Tower.
    if (!narrow()) {
      const tower = w * 0.93
      city.fillStyle = ink
      shape([[-2.6, 0], [-0.9, 30], [0.9, 30], [2.6, 0]], tower)
      shape([[-1, 29], [-3.4, 33], [-2.4, 36], [2.4, 36], [3.4, 33], [1, 29]], tower)
      shape([[-0.7, 36], [-0.18, 55], [0.18, 55], [0.7, 36]], tower)
      lights(tower, ground - 55 * u, '255, 96, 88')
      for (const at of [-2.4, -0.8, 0.8, 2.4]) lights(tower + at * u, ground - 33 * u, GOLD)
    }

    // The Temple of Heaven: three round roofs on a terrace, nearest of all.
    const temple = w * (narrow() ? 0.4 : 0.815)
    city.fillStyle = ink
    shape([[-13, 0], [-12, 2.4], [12, 2.4], [13, 0]], temple)
    shape([[-10, 2], [-9.4, 4.4], [9.4, 4.4], [10, 2]], temple)
    ;[[8.2, 4.4], [6.2, 11], [4.2, 17]].forEach(([half, base]) => {
      city.fillStyle = '#4a2433'
      city.fillRect(temple - half * 0.72 * u, ground - (base + 3.6) * u, half * 1.44 * u, 3.7 * u)
      city.fillStyle = ink
      city.beginPath()
      city.moveTo(temple - half * 1.14 * u, ground - (base + 3) * u)
      city.quadraticCurveTo(temple - half * 0.55 * u, ground - (base + 4) * u, temple - half * 0.4 * u, ground - (base + 7) * u)
      city.lineTo(temple + half * 0.4 * u, ground - (base + 7) * u)
      city.quadraticCurveTo(temple + half * 0.55 * u, ground - (base + 4) * u, temple + half * 1.14 * u, ground - (base + 3) * u)
      city.fill()
      city.strokeStyle = `rgba(${GOLD}, 0.6)`
      city.lineWidth = 0.3 * u
      city.beginPath()
      city.moveTo(temple - half * 1.1 * u, ground - (base + 2.9) * u)
      city.lineTo(temple + half * 1.1 * u, ground - (base + 2.9) * u)
      city.stroke()
    })
    city.fillStyle = ink
    shape([[-1.8, 23.5], [0, 27.5], [1.8, 23.5]], temple)
    lights(temple, ground - 28 * u, GOLD)
  }

  /** Where the year is written: clear of the words. */
  const yearSpot = (): { x: number; y: number } =>
    narrow() ? { x: w * 0.76, y: h * 0.14 } : { x: w * 0.74, y: h * 0.27 }

  const readDigits = (): void => {
    const size = narrow() ? w * 0.13 : Math.min(h * 0.36, w * 0.2)
    const plain = layer(size * 3, size * 1.3, 1)
    plain.font = `700 ${size}px ${SERIF}`
    plain.textAlign = 'center'
    plain.textBaseline = 'middle'
    plain.fillText(year, size * 1.5, size * 0.65)
    const { width, height } = plain.canvas
    const pixels = plain.getImageData(0, 0, width, height).data
    const gap = Math.max(1.6, size / 30)
    digits = []
    for (let y = 0; y < height; y += gap) {
      for (let x = 0; x < width; x += gap) {
        if (pixels[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] > 120) {
          digits.push({ x: x - width / 2, y: y - height / 2 })
        }
      }
    }
  }

  const launch = (x: number, toY: number, burst: Burst): void => {
    launched++
    shells.push({
      x,
      y: h * SHORE,
      toY,
      speed: h * 1.15,
      burst,
      rgb: burst === 'willow' || burst === 'year' ? GOLD : COLOURS[Math.floor(Math.random() * COLOURS.length)],
    })
  }

  const launchAny = (): void => {
    if (launched % 7 === 3) {
      launch(yearSpot().x, yearSpot().y, 'year')
      return
    }
    const roll = Math.random()
    const burst = roll < 0.55 ? 'peony' : roll < 0.78 ? 'ring' : 'willow'
    launch(between(narrow() ? 0.68 : 0.46, 0.96) * w, between(0.14, 0.42) * h, burst)
  }

  const explode = (shell: Shell): void => {
    const { x, rgb, burst } = shell
    const y = shell.toY
    flashes.push({ x, y, rgb, age: 0 })
    if (sparks.length > MAX_SPARKS) return
    if (burst === 'year') {
      for (const digit of digits) {
        sparks.push({
          x, y, vx: 0, vy: 0, age: 0, life: HOLD + between(0.5, 1.2),
          rgb, gravity: h * 0.22, size: 1.5,
          home: { x: x + digit.x, y: y + digit.y },
        })
      }
      return
    }
    const count = burst === 'ring' ? 56 : burst === 'willow' ? 80 : 110
    const reach = h * (narrow() ? between(0.45, 0.6) : between(0.62, 0.95))
    const tilt = between(0.35, 0.8)
    const second = COLOURS[Math.floor(Math.random() * COLOURS.length)]
    for (let i = 0; i < count; i++) {
      const angle = burst === 'ring' ? (i / count) * TAU : between(0, TAU)
      const speed = burst === 'ring' ? reach : reach * Math.sqrt(Math.random())
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * (burst === 'ring' ? tilt : 1),
        age: 0,
        life: burst === 'willow' ? between(1.8, 2.8) : between(1.1, 2),
        rgb: burst === 'peony' && speed < reach * 0.5 ? second : rgb,
        gravity: h * (burst === 'willow' ? 0.26 : 0.16),
        size: burst === 'willow' ? 0.9 : 1.3,
      })
    }
  }

  const step = (dt: number): void => {
    time += dt
    if (dawning) dawn = Math.min(1, dawn + dt / 1.1)

    untilNext -= dt
    if (untilNext <= 0) {
      launchAny()
      untilNext = between(0.5, 1.5)
    }
    if (!struck && Date.now() >= midnight.getTime()) {
      struck = true
      launch(yearSpot().x, yearSpot().y, 'year')
      for (let i = 0; i < 14; i++) launch(w * ((i + 0.5) / 14), between(0.12, 0.45) * h, i % 3 ? 'peony' : 'willow')
    }

    // The trails fade on their own layer, so the sky behind stays clean.
    unfaded += dt
    if (unfaded >= FADE_STEP) {
      trails.globalCompositeOperation = 'destination-out'
      trails.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-unfaded * 4.5)})`
      trails.fillRect(0, 0, w, h)
      unfaded = 0
    }
    trails.globalCompositeOperation = 'lighter'
    trails.lineCap = 'round'

    shells = shells.filter((shell) => {
      const before = shell.y
      // Slows as it nears the top.
      shell.y -= dt * shell.speed * clamp((shell.y - shell.toY) / (h * 0.3), 0.18, 1)
      trails.strokeStyle = `rgba(${GOLD}, 0.75)`
      trails.lineWidth = 1.3
      trails.beginPath()
      trails.moveTo(shell.x, before)
      trails.lineTo(shell.x, shell.y)
      trails.stroke()
      if (shell.y > shell.toY + 1) return true
      explode(shell)
      dawning = true
      return false
    })

    const drag = Math.exp(-dt * 1.9)
    for (const spark of sparks) {
      const { x, y } = spark
      spark.age += dt
      if (spark.home && spark.age < HOLD) {
        const pull = 1 - Math.exp(-dt * 6)
        spark.x += (spark.home.x - x) * pull
        spark.y += (spark.home.y - y) * pull
      } else {
        spark.vx *= drag
        spark.vy = spark.vy * drag + spark.gravity * dt
        spark.x += spark.vx * dt
        spark.y += spark.vy * dt
      }
      const left = 1 - spark.age / spark.life
      if (left <= 0) continue
      // Sparks that hold still would add up to white.
      trails.globalCompositeOperation = spark.home ? 'source-over' : 'lighter'
      const twinkle = left < 0.4 || spark.home ? between(0.45, 1) : 1
      trails.strokeStyle = `rgba(${spark.rgb}, ${clamp(left * 1.6, 0, 1) * twinkle})`
      trails.lineWidth = spark.size * (0.5 + left * 0.7)
      trails.beginPath()
      trails.moveTo(x, y)
      trails.lineTo(spark.x + 0.01, spark.y)
      trails.stroke()
    }
    sparks = sparks.filter((spark) => spark.age < spark.life)
    for (const flash of flashes) flash.age += dt
    flashes = flashes.filter((flash) => flash.age < 0.9)
  }

  const drawWater = (): void => {
    const shore = h * SHORE
    const depth = h - shore
    ctx.fillStyle = wash(ctx, shore, h, ['#1b1638', '#0a0a1f'])
    ctx.fillRect(0, shore, w, depth)
    // What stands above the shore, upside down in rows that sway apart.
    const row = 2
    const ratio = city.canvas.width / w
    const squeeze = 2.6
    for (let y = 0; y < depth; y += row) {
      const from = (shore - (y + row) * squeeze) * ratio
      if (from < 0) break
      const sway = Math.sin(time * 1.6 + y * 0.55) * (0.6 + y * 0.09)
      for (const [source, alpha] of [[city, 0.4], [trails, 0.55]] as const) {
        ctx.globalAlpha = alpha * (1 - (y / depth) * 0.6)
        ctx.drawImage(source.canvas, 0, from, source.canvas.width, row * squeeze * ratio, sway, shore + y, w, row)
      }
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = 'rgba(255, 214, 150, 0.35)'
    ctx.fillRect(0, shore - 0.5, w, 1)
  }

  const drawWords = (): void => {
    const x = w * (narrow() ? 0.06 : 0.05)
    const big = Math.min(w * (narrow() ? 0.125 : 0.078), h * 0.29)
    const small = big * 0.56
    const y = h * (narrow() ? 0.45 : 0.52)
    const arrive = clamp(time / 0.8, 0, 1)
    const ease = 1 - (1 - dawn) ** 3
    ctx.save()
    ctx.shadowColor = 'rgba(4, 5, 20, 0.8)'
    ctx.shadowBlur = 14
    ctx.font = `italic 400 ${small}px ${SERIF}`
    ctx.fillStyle = `rgba(232, 228, 244, ${arrive * (1 - 0.32 * ease)})`
    ctx.fillText(farewell, x, y - big * 1.02)
    if (ease > 0) {
      ctx.globalAlpha = ease
      ctx.font = `italic 500 ${big}px ${SERIF}`
      const width = ctx.measureText(hello).width
      // Gold, with a glint that passes every few seconds.
      const glint = ((time * 0.22) % 1.6) - 0.3
      const gold = ctx.createLinearGradient(x, 0, x + width, 0)
      gold.addColorStop(0, '#ffd27a')
      for (const [offset, colour] of [[-0.12, '#ffdc94'], [0, '#fffbea'], [0.12, '#ffdc94']] as const) {
        gold.addColorStop(clamp(glint + offset, 0, 1), colour)
      }
      gold.addColorStop(1, '#ffc766')
      ctx.shadowColor = `rgba(255, 176, 72, ${0.25 + 0.6 * (1 - ease)})`
      ctx.shadowBlur = 18 + 40 * (1 - ease)
      ctx.fillStyle = gold
      ctx.fillText(hello, x, y + (1 - ease) * big * 0.2)
    }
    ctx.restore()
  }

  const draw = (): void => {
    ctx.drawImage(sky.canvas, 0, 0, w, h)
    for (const flash of flashes) glow(ctx, flash.x, flash.y, h * 0.75, flash.rgb, 0.26 * (1 - flash.age / 0.9))
    ctx.drawImage(trails.canvas, 0, 0, w, h)
    ctx.drawImage(city.canvas, 0, 0, w, h)
    drawWater()
    drawWords()
  }

  return {
    resize(width, height, scale) {
      w = width
      h = height
      paintSky(scale)
      paintCity(scale)
      trails = layer(w, h, scale)
      readDigits()
      shells = []
      sparks = []
      flashes = []
    },
    frame(dt) {
      step(dt)
      draw()
    },
    still() {
      // Run the opening unseen and stop with the year written in the sky.
      trails.clearRect(0, 0, w, h)
      explode({ x: yearSpot().x, y: 0, toY: yearSpot().y, speed: 0, burst: 'year', rgb: GOLD })
      dawning = true
      untilNext = 60
      for (let i = 0; i < 80; i++) step(1 / 60)
      dawn = 1
      flashes = []
      draw()
    },
    press(x, y) {
      launch(x, clamp(y, h * 0.08, h * 0.6), Math.random() < 0.6 ? 'peony' : Math.random() < 0.5 ? 'ring' : 'willow')
    },
  }
}
