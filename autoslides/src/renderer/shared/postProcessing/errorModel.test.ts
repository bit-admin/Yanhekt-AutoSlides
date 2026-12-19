import { describe, expect, it } from 'vitest'
import { parseBannerError, parseError } from './errorModel'

describe('AI error banners', () => {
  it('gives a missing or refused sign-in its own banner, not the 403 one', () => {
    const result = { success: false, error: 'Not signed in', errorKind: 'sign_in_required' as const }
    expect(parseError(result)).toMatchObject({ type: 'sign_in', retryable: false })
    expect(parseBannerError(result)).toEqual({ type: 'sign-in', message: 'Not signed in' })
  })

  it('tells a blocked account apart from a blocked connection', () => {
    const result = { success: false, error: 'x', errorKind: 'account_blocked' as const }
    expect(parseError(result)).toMatchObject({ type: 'account_blocked', retryable: false })
    expect(parseBannerError(result)).toEqual({ type: 'account-blocked', message: 'x' })
  })

  it('keeps a blocked connection and a refused key on the 403 banner', () => {
    expect(parseBannerError({ success: false, error: 'x', errorKind: 'cloudflare_blocked' })).toMatchObject({ type: '403' })
    expect(parseBannerError({ success: false, error: 'x', errorKind: 'auth_failed' })).toMatchObject({ type: '403' })
  })
})
