import { describe, expect, it } from 'vitest'
import { FESTIVE_MODES, festiveWords, LUNAR, pickSpecialMode, specialModeProblem, yearAnimal } from './specialMode'

const on = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour)

describe('the calendar', () => {
  it('has Christmas from 18 to 28 December, whole days', () => {
    expect(pickSpecialMode(undefined, on(12, 17, 23))).toBeNull()
    expect(pickSpecialMode(undefined, on(12, 18, 0))).toBe('christmas')
    expect(pickSpecialMode(undefined, on(12, 28, 23))).toBe('christmas')
  })

  it('has the new year from 29 December to 3 January, over the turn of the year', () => {
    expect(pickSpecialMode('', on(12, 29, 0))).toBe('new-year')
    expect(pickSpecialMode('', on(1, 1))).toBe('new-year')
    expect(pickSpecialMode('', on(1, 3, 23))).toBe('new-year')
    expect(pickSpecialMode('', on(1, 4, 0))).toBeNull()
  })

  it('leaves an ordinary day alone', () => {
    for (const [month, day] of [[3, 15], [4, 20], [7, 1], [8, 12], [11, 11]]) {
      expect(pickSpecialMode(undefined, on(month, day))).toBeNull()
    }
  })

  it('has the lunar festivals of 2027 on their official days', () => {
    const at = (month: number, day: number) => pickSpecialMode(undefined, new Date(2027, month - 1, day, 12))
    // New Year's Day is 6 February; the browser's calendar says the 7th.
    expect([at(2, 3), at(2, 4), at(2, 6), at(2, 12), at(2, 13)]).toEqual([
      null, 'spring-festival', 'spring-festival', 'spring-festival', null,
    ])
    expect([at(6, 6), at(6, 7), at(6, 9), at(6, 10)]).toEqual([null, 'dragon-boat', 'dragon-boat', null])
    expect([at(9, 7), at(9, 8), at(9, 10), at(9, 11)]).toEqual([null, 'teachers-day', 'teachers-day', null])
    expect([at(9, 12), at(9, 13), at(9, 16), at(9, 17)]).toEqual([null, 'mid-autumn', 'mid-autumn', null])
  })

  it('gives Mid-Autumn the days it shares with Teachers’ Day', () => {
    const at = (day: number) => pickSpecialMode(undefined, new Date(2033, 8, day, 12))
    expect([at(8), at(9), at(10)]).toEqual(['mid-autumn', 'mid-autumn', 'teachers-day'])
  })

  it('goes without the lunar festivals once the table runs out', () => {
    expect(pickSpecialMode(undefined, new Date(2041, 1, 1, 12))).toBeNull()
  })
})

describe('the lunar table', () => {
  // The browser's calendar is only ever a day out, so it catches a mistyped row.
  const calendar = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric', timeZone: 'UTC' })
  const near = (year: number, [month, day]: readonly [number, number], lunar: string) =>
    [-1, 0, 1].some((shift) => calendar.format(Date.UTC(year, month - 1, day + shift, 12)) === lunar)

  it('has no gap and no mistyped day', () => {
    const years = Object.keys(LUNAR).map(Number)
    expect(years).toEqual(years.map((_, i) => 2027 + i))
    for (const year of years) {
      expect(near(year, LUNAR[year].newYear, '1/1'), `${year}`).toBe(true)
      expect(near(year, LUNAR[year].dragonBoat, '5/5'), `${year}`).toBe(true)
      expect(near(year, LUNAR[year].midAutumn, '8/15'), `${year}`).toBe(true)
    }
  })
})

describe('a configured mode', () => {
  it('wins over the calendar', () => {
    expect(pickSpecialMode('mourning', on(12, 25))).toBe('mourning')
    expect(pickSpecialMode(' new-year ', on(6, 1))).toBe('new-year')
    expect(pickSpecialMode('off', on(12, 25))).toBeNull()
  })

  it('is refused by the build when mistyped', () => {
    expect(specialModeProblem('newyear')).toContain('newyear')
    for (const raw of [undefined, '', ' ', 'mourning', ...FESTIVE_MODES, 'off']) {
      expect(specialModeProblem(raw)).toBeNull()
    }
  })
})

describe('the words', () => {
  it('name the same two years on both sides of midnight', () => {
    const lines = ['Farewell 2026.', 'Hello 2027.']
    expect(festiveWords('new-year', new Date(2026, 11, 31, 23, 59))).toEqual(lines)
    expect(festiveWords('new-year', new Date(2027, 0, 1, 0, 1))).toEqual(lines)
  })

  it('know the animal of the year', () => {
    expect([2024, 2026, 2027, 2028].map(yearAnimal)).toEqual(['龙', '马', '羊', '猴'])
  })
})
