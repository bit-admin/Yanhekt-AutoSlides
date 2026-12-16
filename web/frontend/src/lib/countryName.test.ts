import { describe, expect, it } from 'vitest'
import { countryInSentence } from './countryName'

describe('countryInSentence', () => {
  it('adds the article where one belongs', () => {
    expect(countryInSentence('NL')).toBe('the Netherlands')
    expect(countryInSentence('US')).toBe('the United States')
    expect(countryInSentence('DE')).toBe('Germany')
  })

  it('uses the short forms for Hong Kong and Macao', () => {
    expect(countryInSentence('hk')).toBe('Hong Kong')
    expect(countryInSentence('MO')).toBe('Macao')
  })

  it('returns null for anything that is not a country code', () => {
    expect(countryInSentence('')).toBeNull()
    expect(countryInSentence('AMS')).toBeNull()
    expect(countryInSentence('1A')).toBeNull()
  })
})
