/**
 * The short serif greeting to the right of the header search on Home.
 * English (one Japanese easter egg, tagged `lang: 'ja'` so it gets Japanese
 * glyphs, not Chinese) and never with a name: a short subset of the desktop
 * app's greetings, picked from the hour and the weekday.
 */

type Bucket =
  | 'general'
  | 'morning' | 'afternoon' | 'evening' | 'night'
  | 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday'

interface HeaderGreeting {
  text: string
  bucket: Bucket
  weight: number
  /** Set when the text is not English; the line carries it as `lang`. */
  lang?: 'ja'
}

export interface PickedGreeting {
  text: string
  lang?: 'ja'
}

export const HEADER_GREETINGS: readonly HeaderGreeting[] = [
  { text: 'Welcome', bucket: 'general', weight: 1 },
  { text: 'Hey there', bucket: 'general', weight: 1 },
  { text: "What's new?", bucket: 'general', weight: 1 },
  { text: 'Back at it!', bucket: 'general', weight: 1 },
  { text: 'Ready to learn?', bucket: 'general', weight: 1 },
  { text: 'Never stop learning', bucket: 'general', weight: 1 },

  { text: 'Good morning', bucket: 'morning', weight: 2 },
  { text: 'Good afternoon', bucket: 'afternoon', weight: 2 },
  { text: 'How was your day?', bucket: 'afternoon', weight: 1 },
  { text: 'Good evening', bucket: 'evening', weight: 2 },
  { text: 'Evening', bucket: 'evening', weight: 1 },
  { text: 'Hello, night owl', bucket: 'night', weight: 4 },
  { text: '今夜は月が綺麗ですね', bucket: 'night', weight: 10, lang: 'ja' },

  { text: 'Happy Monday', bucket: 'monday', weight: 1 },
  { text: 'Happy Tuesday', bucket: 'tuesday', weight: 1 },
  { text: 'Happy Wednesday', bucket: 'wednesday', weight: 1 },
  { text: 'Happy Thursday', bucket: 'thursday', weight: 1 },
  { text: 'Happy Friday', bucket: 'friday', weight: 3 },
  { text: 'Happy Saturday!', bucket: 'saturday', weight: 3 },
  { text: 'Happy Sunday', bucket: 'sunday', weight: 3 },
  { text: 'Sunday session?', bucket: 'sunday', weight: 3 },
]

const DAYS: readonly Bucket[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** The hour's bucket; 4–5 a.m. has none, so only general and day greetings. */
const timeBucket = (hour: number): Bucket | null => {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'afternoon'
  if (hour >= 18 && hour < 21) return 'evening'
  if (hour >= 21 || hour < 4) return 'night'
  return null
}

/** `random` returns [0, 1), as Math.random does. */
export const pickHeaderGreeting = (now: Date, random: () => number = Math.random): PickedGreeting => {
  const active = new Set<Bucket>(['general', DAYS[now.getDay()]])
  const time = timeBucket(now.getHours())
  if (time) active.add(time)
  const pool = HEADER_GREETINGS.filter((g) => active.has(g.bucket))
  const total = pool.reduce((sum, g) => sum + g.weight, 0)
  let roll = random() * total
  let picked = pool[pool.length - 1]
  for (const g of pool) {
    roll -= g.weight
    if (roll < 0) {
      picked = g
      break
    }
  }
  return picked.lang ? { text: picked.text, lang: picked.lang } : { text: picked.text }
}
