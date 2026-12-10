import { describe, expect, it } from 'vitest'
import { HEADER_GREETINGS, pickHeaderGreeting } from './headerGreeting'

// 2026-12-07 is a Monday.
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0)

const MOONLIT = '今夜は月が綺麗ですね'

describe('pickHeaderGreeting', () => {
  it('draws only from general, the hour and the weekday', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) seen.add(pickHeaderGreeting(at(7, 9), () => i / 200).text)
    expect(seen.has('Good morning')).toBe(true)
    expect(seen.has('Happy Monday')).toBe(true)
    expect(seen.has('Welcome')).toBe(true)
    expect(seen.has('Good evening')).toBe(false)
    expect(seen.has('Happy Friday')).toBe(false)
  })

  it('has no time greeting between 4 and 5 a.m.', () => {
    for (let i = 0; i < 100; i++) {
      const { text } = pickHeaderGreeting(at(7, 4), () => i / 100)
      expect(['Good morning', 'Hello, night owl', MOONLIT]).not.toContain(text)
    }
  })

  it('returns a pool entry at the ends of the roll', () => {
    const texts = HEADER_GREETINGS.map((g) => g.text)
    expect(texts).toContain(pickHeaderGreeting(at(13, 23), () => 0).text)
    expect(texts).toContain(pickHeaderGreeting(at(13, 23), () => 0.999999).text)
  })

  it('tags the Japanese night line as ja and leaves English untagged', () => {
    const seen = new Map<string, string | undefined>()
    for (let i = 0; i < 200; i++) {
      const g = pickHeaderGreeting(at(7, 23), () => i / 200)
      seen.set(g.text, g.lang)
    }
    expect(seen.has(MOONLIT)).toBe(true)
    expect(seen.get(MOONLIT)).toBe('ja')
    expect(seen.get('Hello, night owl')).toBeUndefined()
  })

  it('keeps every greeting short and nameless, English unless tagged', () => {
    for (const g of HEADER_GREETINGS) {
      expect(g.text.length).toBeLessThanOrEqual(20)
      expect(g.text).not.toContain('{name}')
      if (!g.lang) expect(g.text).toMatch(/^[\x20-\x7e]+$/)
    }
  })
})
