import { describe, expect, it } from 'vitest'
import { readMourningLine } from './mourning'

describe('readMourningLine', () => {
  it('is off when unset or blank', () => {
    expect(readMourningLine(undefined)).toBeNull()
    expect(readMourningLine('')).toBeNull()
    expect(readMourningLine('  \n')).toBeNull()
  })

  it('gives the line, trimmed', () => {
    expect(readMourningLine('  A line of words ')).toBe('A line of words')
  })
})
