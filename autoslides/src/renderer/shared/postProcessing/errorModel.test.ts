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

  it('says the built-in AI is busy on a 429, and keeps the rate limit banner for other services', () => {
    const result = { success: false, error: 'x', errorKind: 'rate_limited' as const }
    expect(parseBannerError(result, true)).toEqual({ type: 'busy', message: 'x' })
    expect(parseBannerError(result)).toEqual({ type: '429', httpCode: 429, message: 'x' })
  })

  it('says the built-in AI is busy on a 5xx, but not when it is paused or the request was refused', () => {
    for (const [status, errorKind] of [[500, 'server_error'], [502, 'server_error'], [503, 'service_unavailable']] as const) {
      const result = { success: false, error: `HTTP ${status}: x`, errorKind }
      expect(parseBannerError(result, true)).toEqual({ type: 'busy', message: `HTTP ${status}: x` })
      expect(parseBannerError(result)).toEqual({ type: 'http', httpCode: status, message: `HTTP ${status}: x` })
    }
    expect(parseBannerError({ success: false, error: 'HTTP 503: x', errorKind: 'ai_paused' }, true)).toMatchObject({ type: 'paused' })
    expect(parseBannerError({ success: false, error: 'HTTP 400: x', errorKind: 'bad_request' }, true)).toMatchObject({ type: 'http', httpCode: 400 })
  })

  it('does not call a used-up daily quota busy', () => {
    expect(parseBannerError({ success: false, error: 'x', errorKind: 'quota_exceeded' }, true)).toMatchObject({ type: '429' })
  })
})
