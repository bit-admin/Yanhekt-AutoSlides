import { describe, expect, it } from 'vitest'
import { HEADER_GREETINGS, moonAge, pickHeaderGreeting } from './headerGreeting'

const at = (month: number, day: number, hour: number) => new Date(2026, month - 1, day, hour, 0, 0)

const MOONLIT = '今夜は月が綺麗ですね'
const STARS = '星が綺麗ですね'

/** Every line the pick can give at `now`, with the share of rolls it got. */
const shares = (now: Date): Map<string, number> => {
  const counts = new Map<string, number>()
  const n = 1000
  for (let i = 0; i < n; i++) {
    const { text } = pickHeaderGreeting(now, () => i / n)
    counts.set(text, (counts.get(text) ?? 0) + 1 / n)
  }
  return counts
}

describe('pickHeaderGreeting', () => {
  it('waits for each line’s hour and season', () => {
    // 2026-04-08 is a Wednesday, at dawn in spring.
    const spring = shares(at(4, 8, 5))
    expect(spring.has('春はあけぼの')).toBe(true)
    expect(spring.has('冬はつとめて')).toBe(false)
    expect(spring.has(MOONLIT)).toBe(false)
    expect(spring.has('Golden afternoon')).toBe(false)

    // 2026-10-14 is a Wednesday, an autumn evening.
    const autumn = shares(at(10, 14, 18))
    expect(autumn.has('秋は夕暮れ')).toBe(true)
    expect(autumn.has('Season of mists')).toBe(true)
    expect(autumn.has('If Winter comes…')).toBe(false)
  })

  it('keeps the moon line out at night, brighter at the full moon', () => {
    // 2026-12-24 is near the full moon; 2026-12-09 is neither full nor new.
    expect(moonAge(at(12, 24, 23))).toBeGreaterThan(13)
    expect(moonAge(at(12, 24, 23))).toBeLessThan(16.5)
    const full = shares(at(12, 24, 23)).get(MOONLIT) ?? 0
    const plain = shares(at(12, 9, 23)).get(MOONLIT) ?? 0
    expect(plain).toBeGreaterThan(0)
    expect(full).toBeGreaterThan(plain * 2)
  })

  it('brings the stars out on moonless nights', () => {
    // 2026-12-09 is about a new moon.
    const age = moonAge(at(12, 9, 23))
    expect(Math.min(age, 29.53 - age)).toBeLessThan(1.5)
    const newMoon = shares(at(12, 9, 23)).get(STARS) ?? 0
    const fullMoon = shares(at(12, 24, 23)).get(STARS) ?? 0
    expect(newMoon).toBeGreaterThan(fullMoon * 2)
  })

  it('answers the full moon with the reply, and only then', () => {
    expect(shares(at(12, 24, 23)).has('月はずっと綺麗でしたよ')).toBe(true)
    expect(shares(at(12, 9, 23)).has('月はずっと綺麗でしたよ')).toBe(false)
    expect(shares(at(12, 24, 10)).has('月はずっと綺麗でしたよ')).toBe(false)
  })

  it('ends the morning at 9 and gives 9 to noon only the lines for any hour', () => {
    // 2026-04-08, spring: the morning lines are out at 8, gone at 10.
    expect(shares(at(4, 8, 8)).has('Juliet is the sun')).toBe(true)
    expect(shares(at(4, 8, 9)).has('Juliet is the sun')).toBe(false)
    expect(shares(at(4, 8, 10)).has('春眠暁を覚えず')).toBe(false)
    expect(shares(at(4, 8, 12)).has('Golden afternoon')).toBe(true)
  })

  it('keeps As you wish rare, even when only the lines for any hour are out', () => {
    expect(shares(at(12, 9, 10)).get('As you wish') ?? 0).toBeLessThan(0.2)
    expect(shares(at(12, 9, 23)).get('As you wish') ?? 0).toBeLessThan(0.05)
  })

  it('always has a line to give', () => {
    for (let month = 1; month <= 12; month++) {
      for (let hour = 0; hour < 24; hour++) {
        const texts = HEADER_GREETINGS.map((g) => g.text)
        expect(texts).toContain(pickHeaderGreeting(at(month, 15, hour), () => 0).text)
        expect(texts).toContain(pickHeaderGreeting(at(month, 15, hour), () => 0.999999).text)
      }
    }
  })

  it('tags Japanese as ja, Chinese as zh-Hant, and leaves English untagged', () => {
    // 2026-10-14, an autumn night: the moon line, 此秋聲也 and Bright star are all out.
    const night = at(10, 14, 23)
    const seen = new Set<string>()
    for (let i = 0; i < 1000; i++) {
      const g = pickHeaderGreeting(night, () => i / 1000)
      seen.add(g.text)
      if (g.text === MOONLIT) expect(g.lang).toBe('ja')
      if (g.text === '此秋聲也') expect(g.lang).toBe('zh-Hant')
      if (g.text === 'Bright star') expect(g.lang).toBeUndefined()
    }
    expect(seen).toContain(MOONLIT)
    expect(seen).toContain('此秋聲也')
    expect(seen).toContain('Bright star')
  })

  it('keeps the Lantern Festival line for its full moon', () => {
    // 2026-03-03 is the Lantern Festival, at the full moon; 2026-03-17 is near the new moon.
    expect(shares(at(3, 3, 19)).has('月上柳梢頭')).toBe(true)
    expect(shares(at(3, 17, 19)).has('月上柳梢頭')).toBe(false)
    expect(shares(at(12, 24, 19)).has('月上柳梢頭')).toBe(false)
  })

  it('keeps every line short and nameless, English unless tagged', () => {
    for (const g of HEADER_GREETINGS) {
      expect(g.text).not.toContain('{name}')
      if (g.lang === 'ja') {
        expect(g.text.length).toBeLessThanOrEqual(11)
      } else if (g.lang === 'zh-Hant') {
        // One line of verse or prose, Han characters only: no punctuation.
        expect(g.text.length).toBeLessThanOrEqual(11)
        expect(g.text).toMatch(/^[\u4e00-\u9fff]+$/)
      } else {
        expect(g.text.length).toBeLessThanOrEqual(24)
        expect(g.text).toMatch(/^[\x20-\x7e…]+$/)
      }
    }
  })
})
