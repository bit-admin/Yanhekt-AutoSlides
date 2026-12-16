/**
 * A country's English name as it reads inside a sentence ("designed for use
 * in the Netherlands"), from its ISO 3166-1 alpha-2 code. Names come from the
 * browser's `Intl.DisplayNames`; the overrides keep the short forms a reader
 * expects and add the article where one belongs.
 */

const NAMES: Readonly<Record<string, string>> = {
  HK: 'Hong Kong',
  MO: 'Macao',
  CD: 'Democratic Republic of the Congo',
}

/** Names that take "the" in running text. */
const WITH_THE: ReadonlySet<string> = new Set([
  'AE', 'BS', 'CD', 'CF', 'DO', 'GB', 'GM', 'KY', 'MV', 'NL', 'PH', 'PS', 'US',
])

/** `code`'s English name for a sentence, or null when unknown. */
export function countryInSentence(code: string): string | null {
  const upper = code.toUpperCase()
  if (!/^[A-Z]{2}$/.test(upper)) return null
  let name: string | undefined = NAMES[upper]
  if (!name) {
    try {
      name = new Intl.DisplayNames(['en-GB'], { type: 'region', fallback: 'none' }).of(upper)
    } catch {
      return null
    }
  }
  if (!name) return null
  return WITH_THE.has(upper) ? `the ${name}` : name
}
