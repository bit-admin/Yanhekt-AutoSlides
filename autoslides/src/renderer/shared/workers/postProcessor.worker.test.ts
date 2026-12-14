import { beforeAll, describe, expect, it } from 'vitest'

// The worker assigns self.onmessage on load.
let applyDCT: (pixels: Uint8ClampedArray, size: number, keep: number) => number[]

beforeAll(async () => {
  ;(globalThis as { self?: unknown }).self ??= globalThis
  ;({ applyDCT } = await import('./postProcessor.worker'))
})

/** The full 64×64 transform pHash used before only the kept block was computed. */
function fullDCT(pixels: Uint8ClampedArray, size: number): number[] {
  const coeffs: number[] = []
  const pi_div_2s = Math.PI / (2 * size)
  for (let u = 0; u < size; u++) {
    for (let v = 0; v < size; v++) {
      let sum = 0
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          sum += pixels[(y * size + x) * 4] * Math.cos((2 * x + 1) * u * pi_div_2s) * Math.cos((2 * y + 1) * v * pi_div_2s)
        }
      }
      const c_u = u === 0 ? 1 / Math.sqrt(2) : 1
      const c_v = v === 0 ? 1 / Math.sqrt(2) : 1
      coeffs.push((2 / size) * c_u * c_v * sum)
    }
  }
  return coeffs
}

function testImage(seed: number, size: number): Uint8ClampedArray {
  let state = seed
  const next = () => (state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
  const pixels = new Uint8ClampedArray(size * size * 4)
  const background = 200 + Math.floor(next() * 55)
  for (let i = 0; i < size * size; i++) pixels[i * 4] = background
  // Text-like blocks on a flat slide, plus one pure-noise image.
  for (let b = 0; b < 12; b++) {
    const x0 = Math.floor(next() * size)
    const y0 = Math.floor(next() * size)
    const shade = Math.floor(next() * 120)
    for (let y = y0; y < Math.min(size, y0 + 4); y++) {
      for (let x = x0; x < Math.min(size, x0 + 20); x++) pixels[(y * size + x) * 4] = shade
    }
  }
  if (seed === 3) for (let i = 0; i < size * size; i++) pixels[i * 4] = Math.floor(next() * 256)
  return pixels
}

describe('applyDCT', () => {
  it('gives the kept block bit-identical to the full transform, so stored hashes stay valid', () => {
    const size = 64
    const keep = 16
    for (const seed of [1, 2, 3]) {
      const pixels = testImage(seed, size)
      const full = fullDCT(pixels, size)
      const kept = applyDCT(pixels, size, keep)
      expect(kept).toHaveLength(keep * keep)
      for (let u = 0; u < keep; u++) {
        for (let v = 0; v < keep; v++) {
          expect(Object.is(kept[u * keep + v], full[u * size + v])).toBe(true)
        }
      }
    }
  })
})
