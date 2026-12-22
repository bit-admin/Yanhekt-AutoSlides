/**
 * Special modes: how Home dresses for an occasion, with a scene at its top.
 *
 *  - By the calendar: `HOLIDAYS` below, by the visitor's own date. They come
 *    and go every year with nothing to build or deploy.
 *  - Configured: `VITE_SPECIAL_MODE` at build time (in the shell or
 *    `frontend/.env.local`), which wins over the calendar. `mourning` is only
 *    ever set this way, for as long as that build is live. A holiday's name
 *    shows it out of season; `off` keeps every day ordinary.
 *
 * The demo build ignores both, so it always looks the same; `npm run demo`
 * honours them, to preview a mode without an account.
 */

export const FESTIVE_MODES = [
  'spring-festival',
  'dragon-boat',
  'teachers-day',
  'mid-autumn',
  'christmas',
  'new-year',
] as const
export type FestiveMode = (typeof FESTIVE_MODES)[number]
export type SpecialMode = FestiveMode | 'mourning'

/** A day of the year, [month, day]. */
type Day = readonly [number, number]

/**
 * The lunar festivals' days, from the Hong Kong Observatory's calendar tables:
 * Chinese New Year (1st of the 1st month), Dragon Boat (5th of the 5th) and
 * Mid-Autumn (15th of the 8th). A table, because the browser's own Chinese
 * calendar (`Intl`) is a day out when the new moon falls near midnight, as it
 * does for the new years of 2027 and 2030. Past its last year these festivals
 * stop showing: add rows from
 * https://www.hko.gov.hk/en/gts/time/conversion.htm
 */
export const LUNAR: Readonly<Record<number, { newYear: Day; dragonBoat: Day; midAutumn: Day }>> = {
  2027: { newYear: [2, 6], dragonBoat: [6, 9], midAutumn: [9, 15] },
  2028: { newYear: [1, 26], dragonBoat: [5, 28], midAutumn: [10, 3] },
  2029: { newYear: [2, 13], dragonBoat: [6, 16], midAutumn: [9, 22] },
  2030: { newYear: [2, 3], dragonBoat: [6, 5], midAutumn: [9, 12] },
  2031: { newYear: [1, 23], dragonBoat: [6, 24], midAutumn: [10, 1] },
  2032: { newYear: [2, 11], dragonBoat: [6, 12], midAutumn: [9, 19] },
  2033: { newYear: [1, 31], dragonBoat: [6, 1], midAutumn: [9, 8] },
  2034: { newYear: [2, 19], dragonBoat: [6, 20], midAutumn: [9, 27] },
  2035: { newYear: [2, 8], dragonBoat: [6, 10], midAutumn: [9, 16] },
  2036: { newYear: [1, 28], dragonBoat: [5, 30], midAutumn: [10, 4] },
  2037: { newYear: [2, 15], dragonBoat: [6, 18], midAutumn: [9, 24] },
  2038: { newYear: [2, 4], dragonBoat: [6, 7], midAutumn: [9, 13] },
  2039: { newYear: [1, 24], dragonBoat: [5, 27], midAutumn: [10, 2] },
  2040: { newYear: [2, 12], dragonBoat: [6, 14], midAutumn: [9, 20] },
}

interface Holiday {
  mode: FestiveMode
  /** The holiday's day in a year; undefined when the table has run out. */
  day: (year: number) => Day | undefined
  /** Shown from this many days before it to this many after. */
  before: number
  after: number
}

/** The first that holds the date wins. */
export const HOLIDAYS: readonly Holiday[] = [
  // From two days before to the seventh of the first month.
  { mode: 'spring-festival', day: (year) => LUNAR[year]?.newYear, before: 2, after: 6 },
  { mode: 'dragon-boat', day: (year) => LUNAR[year]?.dragonBoat, before: 2, after: 0 },
  // The moon is as round on the sixteenth. Before Teachers' Day, which it can meet.
  { mode: 'mid-autumn', day: (year) => LUNAR[year]?.midAutumn, before: 2, after: 1 },
  { mode: 'teachers-day', day: () => [9, 10], before: 2, after: 0 },
  // 18 to 28 December.
  { mode: 'christmas', day: () => [12, 25], before: 7, after: 3 },
  // 29 December to 3 January: the year's last days and the New Year holiday.
  { mode: 'new-year', day: () => [1, 1], before: 3, after: 2 },
]

const CONFIGURED = ['mourning', ...FESTIVE_MODES, 'off'] as const
type Configured = (typeof CONFIGURED)[number]

const readText = (raw: unknown): string | null => (typeof raw === 'string' && raw.trim()) || null

/** What the build asks for; null leaves it to the calendar. */
const readConfigured = (raw: unknown): Configured | null =>
  CONFIGURED.find((name) => name === readText(raw)) ?? null

/** What is wrong with the build's setting, or null. */
export const specialModeProblem = (raw: unknown): string | null => {
  const named = readText(raw)
  return named && !readConfigured(named)
    ? `VITE_SPECIAL_MODE is "${named}"; use one of: ${CONFIGURED.join(', ')}, or leave it unset`
    : null
}

const holidayOn = (now: Date): FestiveMode | null => {
  const year = now.getFullYear()
  // Whole days, counted in UTC so that no clock change can shorten one.
  const today = Date.UTC(year, now.getMonth(), now.getDate())
  const holds = ({ day, before, after }: Holiday): boolean =>
    // Next year's too: the days before 1 January are in this one.
    [year, year + 1].some((of) => {
      const on = day(of)
      if (!on) return false
      const away = (today - Date.UTC(of, on[0] - 1, on[1])) / 86_400_000
      return away >= -before && away <= after
    })
  return HOLIDAYS.find(holds)?.mode ?? null
}

/** The configured mode, else the calendar's. */
export const pickSpecialMode = (configured: unknown, now: Date): SpecialMode | null => {
  const asked = readConfigured(configured)
  if (asked) return asked === 'off' ? null : asked
  return holidayOn(now)
}

/** The turn of the year nearest to `now`: in December this year and the next, in January the last and this. */
export const turnOfYear = (now: Date): { from: number; to: number } => {
  const to = now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0)
  return { from: to - 1, to }
}

/** The animal of the Chinese year that starts in `year`. */
export const yearAnimal = (year: number): string => '鼠牛虎兔龙蛇马羊猴鸡狗猪'[(((year - 4) % 12) + 12) % 12]

/** The scene's words, a line each. */
export const festiveWords = (mode: FestiveMode, now: Date): string[] => {
  switch (mode) {
    case 'spring-festival':
      return ['新春快乐', 'Happy Chinese New Year']
    case 'dragon-boat':
      return ['端午安康', 'Happy Dragon Boat Festival']
    case 'teachers-day':
      return ['教师节快乐', 'Thank you, teachers.']
    case 'mid-autumn':
      return ['中秋快乐', 'Happy Mid-Autumn Festival']
    case 'christmas':
      return ['Happy Holidays!']
    case 'new-year': {
      const { from, to } = turnOfYear(now)
      return [`Farewell ${from}.`, `Hello ${to}.`]
    }
  }
}

let picked: SpecialMode | null | undefined

/** Today's mode, picked once per page load so the header and Home always agree. */
export const specialMode = (): SpecialMode | null => {
  if (picked === undefined) {
    picked =
      __DEMO__ && !import.meta.env.DEV
        ? null
        : pickSpecialMode(import.meta.env.VITE_SPECIAL_MODE, new Date())
  }
  return picked
}

export const festiveMode = (): FestiveMode | null => {
  const mode = specialMode()
  return mode === 'mourning' ? null : mode
}
