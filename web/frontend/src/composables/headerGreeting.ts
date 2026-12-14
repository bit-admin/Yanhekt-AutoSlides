/**
 * The short serif line to the right of the header search on Home: easter
 * eggs, quotes in English and Japanese that mean more than they say
 * (Japanese tagged `lang: 'ja'` so it gets Japanese glyphs, not Chinese),
 * never with a name. Each line waits for its moment: the hour, the season,
 * the moon.
 */

type Time = 'dawn' | 'morning' | 'afternoon' | 'evening' | 'night'
type Moon = 'full' | 'new'

interface When {
  /** Any of these hours' buckets. */
  time?: readonly Time[]
  /** Any of these months, 1–12. */
  months?: readonly number[]
  /** Within a day and a half of this phase. */
  moon?: Moon
}

interface HeaderGreeting {
  text: string
  weight: number
  /** Every condition given must hold; none given means any time. */
  when?: When
  /** Set when the text is not English; the line carries it as `lang`. */
  lang?: 'ja'
}

export interface PickedGreeting {
  text: string
  lang?: 'ja'
}

const SPRING = [3, 4, 5]
const SUMMER = [6, 7, 8]
const AUTUMN = [9, 10, 11]
const WINTER = [12, 1, 2]

/**
 * Quotes that say more than their words, for those who know them. Each
 * comment gives the source and what the line means between the lines.
 *
 * Weights are set by how often a line shows over a year, not within one
 * draw: a line for any hour is in every draw, so it weighs little, and a
 * line with a narrow moment weighs more to be seen at all. The moon line
 * is the most common overall.
 */
export const HEADER_GREETINGS: readonly HeaderGreeting[] = [
  // Any time.
  // The Princess Bride: what Westley says every time he means "I love you".
  { text: 'As you wish', weight: 0.5 },
  // The Outsiders (from Frost's "Nothing Gold Can Stay"): stay as you are.
  { text: 'Stay gold', weight: 1 },
  // Soseki's first novel, by the man the moon line is told of.
  { text: '吾輩は猫である', weight: 1, lang: 'ja' },
  // The tea ceremony: this meeting will not come again, so treasure it.
  { text: '一期一会', weight: 1, lang: 'ja' },

  // The Pillow Book: each season's loveliest hour, at that hour.
  { text: '春はあけぼの', weight: 24, lang: 'ja', when: { time: ['dawn'], months: SPRING } },
  { text: '夏は夜', weight: 24, lang: 'ja', when: { time: ['night'], months: SUMMER } },
  { text: '秋は夕暮れ', weight: 24, lang: 'ja', when: { time: ['evening'], months: AUTUMN } },
  { text: '冬はつとめて', weight: 24, lang: 'ja', when: { time: ['dawn'], months: WINTER } },

  // Morning.
  // Romeo and Juliet: "It is the east, and Juliet is the sun", said of her.
  { text: 'Juliet is the sun', weight: 4, when: { time: ['dawn', 'morning'] } },
  // Meng Haoran, as Japan reads him: spring sleep that misses the dawn (you overslept).
  { text: '春眠暁を覚えず', weight: 12, lang: 'ja', when: { time: ['morning'], months: SPRING } },

  // Afternoon.
  // Lewis Carroll: the boat trip on which he first told Alice's story.
  { text: 'Golden afternoon', weight: 4, when: { time: ['afternoon'] } },
  // Sonnet 18, "… to a summer's day?": you are lovelier.
  { text: 'Shall I compare thee…', weight: 12, when: { time: ['afternoon'], months: SUMMER } },

  // Evening and night: the moon line and its family. Soseki is said to
  // have rendered "I love you" as 月が綺麗ですね; the replies and the other
  // skies grew around it.
  // The sunset: I want to know you better.
  { text: '夕日が綺麗ですね', weight: 12, lang: 'ja', when: { time: ['evening'] } },
  // The moon: I love you. Out every night, brightest near the full moon.
  { text: '今夜は月が綺麗ですね', weight: 20, lang: 'ja', when: { time: ['night'] } },
  { text: '今夜は月が綺麗ですね', weight: 60, lang: 'ja', when: { time: ['evening', 'night'], moon: 'full' } },
  // The reply: I have loved you all along.
  { text: '月はずっと綺麗でしたよ', weight: 16, lang: 'ja', when: { time: ['night'], moon: 'full' } },
  // The stars: you do not know how I feel. They come out on moonless nights.
  { text: '星が綺麗ですね', weight: 8, lang: 'ja', when: { time: ['night'] } },
  { text: '星が綺麗ですね', weight: 32, lang: 'ja', when: { time: ['night'], moon: 'new' } },
  // Keats, to Fanny Brawne: "Bright star, would I were stedfast as thou art".
  { text: 'Bright star', weight: 8, when: { time: ['night'] } },
  // Peter Pan: "… and straight on till morning", the way to Neverland.
  { text: 'Second star to the right', weight: 8, when: { time: ['night'] } },
  // Gone with the Wind's last line: whatever today was, there is tomorrow.
  { text: 'Tomorrow is another day', weight: 8, when: { time: ['evening', 'night'] } },

  // Seasons, any hour.
  // The oldest English round: summer is coming in.
  { text: 'Sumer is icumen in', weight: 4, when: { months: [5, 6] } },
  // Keats, To Autumn: "… and mellow fruitfulness".
  { text: 'Season of mists', weight: 2, when: { months: AUTUMN } },
  // Shelley, Ode to the West Wind: "… can Spring be far behind?"
  { text: 'If Winter comes…', weight: 2, when: { months: WINTER } },
]

/** The hour's bucket; 9 to noon has none, so only the lines for any hour. */
const timeOf = (hour: number): Time | null => {
  if (hour >= 4 && hour < 7) return 'dawn'
  if (hour >= 7 && hour < 9) return 'morning'
  if (hour >= 9 && hour < 12) return null
  if (hour >= 12 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 21) return 'evening'
  return 'night'
}

/** A new moon (2000-01-06 18:14 UTC) and the mean synodic month. */
const NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14)
const SYNODIC_DAYS = 29.530588853
const MOON_SLACK_DAYS = 1.5

/** Days since the last new moon, 0 to the synodic month. */
export const moonAge = (now: Date): number => {
  const days = (now.getTime() - NEW_MOON_MS) / 86_400_000
  return ((days % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS
}

const moonOf = (now: Date): Moon | null => {
  const age = moonAge(now)
  if (Math.abs(age - SYNODIC_DAYS / 2) <= MOON_SLACK_DAYS) return 'full'
  if (age <= MOON_SLACK_DAYS || age >= SYNODIC_DAYS - MOON_SLACK_DAYS) return 'new'
  return null
}

const holds = (when: When | undefined, now: Date): boolean => {
  if (!when) return true
  const month = now.getMonth() + 1
  if (when.time) {
    const time = timeOf(now.getHours())
    if (!time || !when.time.includes(time)) return false
  }
  if (when.months && !when.months.includes(month)) return false
  if (when.moon && moonOf(now) !== when.moon) return false
  return true
}

/** `random` returns [0, 1), as Math.random does. */
export const pickHeaderGreeting = (now: Date, random: () => number = Math.random): PickedGreeting => {
  const pool = HEADER_GREETINGS.filter((g) => holds(g.when, now))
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
