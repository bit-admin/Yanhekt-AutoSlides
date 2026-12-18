/**
 * The short serif line to the right of the header search on Home: easter
 * eggs, quotes in English, Japanese and classical Chinese that mean more
 * than they say (Japanese tagged `lang: 'ja'` and Chinese `lang: 'zh-Hant'`,
 * so each gets its own glyphs), never with a name. Each line waits for its moment: the hour, the season,
 * the moon.
 */

type Time = 'dawn' | 'morning' | 'afternoon' | 'evening' | 'night'
type Moon = 'full' | 'new'
/** The line's language when it is not English; carried as its `lang`. */
export type GreetingLang = 'ja' | 'zh-Hant'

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
  lang?: GreetingLang
}

export interface PickedGreeting {
  text: string
  lang?: GreetingLang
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
  // Harry Potter, "After all this time?": I never stopped loving her.
  { text: 'Always', weight: 1 },
  // The Fault in Our Stars: "Maybe okay will be our always."
  { text: 'Okay? Okay.', weight: 0.5 },
  // Casablanca: we part, but what we had stays ours.
  { text: "We'll always have Paris", weight: 1 },
  // E. E. Cummings, "… (i carry it in my heart)": you are with me wherever I go.
  { text: 'I carry your heart', weight: 1 },
  // Beethoven to the Immortal Beloved, "… ever ours": we belong to each other.
  { text: 'Ever thine, ever mine', weight: 1 },
  // Citizen Kane: the sled, the childhood a whole life could not buy back.
  { text: 'Rosebud', weight: 1 },
  // Alice in Wonderland: the further in, the stranger and the better.
  { text: 'Curiouser and curiouser', weight: 1 },
  // Whitman, as Dead Poets Society's students stand on their desks: thank you, teacher.
  { text: 'O Captain! my Captain!', weight: 1 },
  // Dickinson, "'Hope' is the thing with feathers": hope, which never asks for anything.
  { text: 'The thing with feathers', weight: 1 },
  // Bai Juyi, as Japan recites him: at the time of snow, moon and flowers I miss you most.
  { text: '雪月花', weight: 1, lang: 'ja' },
  // Hyakunin Isshu 40, "… わが恋は": however I hide it, my love shows in my face.
  { text: '忍ぶれど色に出でにけり', weight: 1, lang: 'ja' },
  // Nalan Xingde: if only life stayed as it was when we first met.
  { text: '人生若只如初見', weight: 1, lang: 'zh-Hant' },
  // Wen Tingyun, "… 入骨相思知不知": a longing set to the bone; do you know?
  { text: '玲瓏骰子安紅豆', weight: 1, lang: 'zh-Hant' },
  // The Book of Songs, 大雅·蕩: all things have a beginning, few see it to the end.
  { text: '靡不有初鮮克有終', weight: 1, lang: 'zh-Hant' },
  // The Book of Documents, 大禹謨, "… 允執厥中": refined and single-minded.
  { text: '惟精惟一', weight: 1, lang: 'zh-Hant' },
  // The Book of Documents, 說命: teaching is half of learning.
  { text: '惟斆學半', weight: 1, lang: 'zh-Hant' },
  // The Book of Rites, 學記, "… 教然後知困": only study shows you what you lack.
  { text: '學然後知不足', weight: 1, lang: 'zh-Hant' },
  // Xunzi, 修身, "… 事雖小，不為不成": near as the road is, you arrive only by walking it.
  { text: '道雖邇不行不至', weight: 1, lang: 'zh-Hant' },
  // Wenxin Diaolong, 知音, "… 觀千劍而後識器": play a thousand tunes before you know music.
  { text: '操千曲而後曉聲', weight: 1, lang: 'zh-Hant' },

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
  // Homer: every new day of the Odyssey's long way home begins with her.
  { text: 'Rosy-fingered Dawn', weight: 4, when: { time: ['dawn'] } },
  // The Beatles, "… it's been a long cold lonely winter": it is over.
  { text: 'Here comes the sun', weight: 8, when: { time: ['dawn', 'morning'], months: [2, 3] } },
  // The Great Learning, 湯's washbasin: new each day, and new again.
  { text: '苟日新日日新又日新', weight: 4, lang: 'zh-Hant', when: { time: ['dawn', 'morning'] } },
  // The Book of Songs, 齊風·雞鳴: "the cock has crowed" – "that was only the flies".
  { text: '雞既鳴矣朝既盈矣', weight: 4, lang: 'zh-Hant', when: { time: ['dawn', 'morning'] } },
  // Du Fu, Welcome Rain on a Spring Night: at dawn, the city heavy with wet flowers.
  { text: '曉看紅濕處', weight: 12, lang: 'zh-Hant', when: { time: ['dawn'], months: SPRING } },

  // Afternoon.
  // Lewis Carroll: the boat trip on which he first told Alice's story.
  { text: 'Golden afternoon', weight: 4, when: { time: ['afternoon'] } },
  // Sonnet 18, "… to a summer's day?": you are lovelier.
  { text: 'Shall I compare thee…', weight: 12, when: { time: ['afternoon'], months: SUMMER } },
  // Bashō at Yamadera, "… 岩にしみ入る蝉の声": a stillness the cicadas only deepen.
  { text: '閑かさや', weight: 8, lang: 'ja', when: { time: ['afternoon'], months: SUMMER } },

  // Evening and night: the moon line and its family. Soseki is said to
  // have rendered "I love you" as 月が綺麗ですね; the replies and the other
  // skies grew around it.
  // The sunset: I want to know you better.
  { text: '夕日が綺麗ですね', weight: 12, lang: 'ja', when: { time: ['evening'] } },
  // Bai Juyi to Liu Shijiu, "… 能飲一杯無": snow is coming; come and have a drink with me.
  { text: '晚來天欲雪', weight: 12, lang: 'zh-Hant', when: { time: ['evening'], months: WINTER } },
  // Shengchazi, the Lantern Festival (the year's first full moon), "… 人約黃昏後".
  { text: '月上柳梢頭', weight: 24, lang: 'zh-Hant', when: { time: ['evening', 'night'], months: [2, 3], moon: 'full' } },
  // Buson, "菜の花や…": the full moon rises in the east as the sun sets in the west.
  { text: '月は東に日は西に', weight: 24, lang: 'ja', when: { time: ['evening'], months: SPRING, moon: 'full' } },
  // Fly Me to the Moon, "… in other words, I love you": the moon line in English.
  { text: 'Fly me to the moon', weight: 12, when: { time: ['evening', 'night'], moon: 'full' } },
  // Zhang Ruoxu, A Moonlit Night on the Spring River: I would follow the moonlight to shine on you.
  { text: '願逐月華流照君', weight: 24, lang: 'zh-Hant', when: { time: ['night'], months: SPRING, moon: 'full' } },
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
  // Romeo and Juliet, "… that I shall say good night till it be morrow": I do not want to go.
  { text: 'Such sweet sorrow', weight: 4, when: { time: ['night'] } },
  // Macbeth, as Japan says it ("The night is long that never finds the day"): hold on.
  { text: '明けない夜はない', weight: 4, lang: 'ja', when: { time: ['night'] } },
  // Frost, a snowy evening: "… and miles to go before I sleep", promises to keep.
  { text: 'And miles to go…', weight: 8, when: { time: ['evening', 'night'], months: WINTER } },
  // Joyce, The Dead: the snow falls on all the living and the dead alike.
  { text: 'Snow was general', weight: 4, when: { time: ['night'], months: [12, 1] } },
  // Ouyang Xiu, 秋聲賦: the sound of autumn at night, and all it carries.
  { text: '此秋聲也', weight: 8, lang: 'zh-Hant', when: { time: ['night'], months: AUTUMN } },

  // Seasons, any hour.
  // Chaucer: in April folk long to go on pilgrimage.
  { text: 'Whan that Aprille', weight: 4, when: { months: [4] } },
  // Sonnet 18, "Rough winds do shake…": nothing lovely lasts, except you in these lines.
  { text: 'The darling buds of May', weight: 4, when: { months: [5] } },
  // Issa: skinny frog, don't lose, I'm on your side.
  { text: '痩蛙まけるな一茶是に有', weight: 2, lang: 'ja', when: { months: SPRING } },
  // The Analects, 先進: 曾皙's wish, a late-spring outing, and Confucius says 吾與點也.
  { text: '浴乎沂風乎舞雩', weight: 4, lang: 'zh-Hant', when: { months: [4, 5] } },
  // Tao Yuanming, 讀山海經, "… 吾亦愛吾廬": early summer, and I love my own hut.
  { text: '孟夏草木長', weight: 4, lang: 'zh-Hant', when: { months: [5] } },
  // The oldest English round: summer is coming in.
  { text: 'Sumer is icumen in', weight: 4, when: { months: [5, 6] } },
  // Bashō at Hiraizumi, "… 兵どもが夢の跡": summer grass, where warriors once dreamed.
  { text: '夏草や', weight: 2, lang: 'ja', when: { months: SUMMER } },
  // Frost: two roads in a yellow wood, "… and that has made all the difference".
  { text: 'Two roads diverged', weight: 2, when: { months: AUTUMN } },
  // Huainanzi, 說山訓: one falling leaf, and you know the year is ending.
  { text: '見一葉落而知歲之將暮', weight: 2, lang: 'zh-Hant', when: { months: AUTUMN } },
  // Keats, To Autumn: "… and mellow fruitfulness".
  { text: 'Season of mists', weight: 2, when: { months: AUTUMN } },
  // Shelley, Ode to the West Wind: "… can Spring be far behind?"
  { text: 'If Winter comes…', weight: 2, when: { months: WINTER } },
  // The Analects, 子罕: only in the cold do you see the pine and cypress stay green.
  { text: '歲寒然後知松柏之後彫也', weight: 2, lang: 'zh-Hant', when: { months: WINTER } },
  // Rossetti, In the Bleak Midwinter: "What can I give Him … give my heart."
  { text: 'In the bleak midwinter', weight: 4, when: { months: [12] } },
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
