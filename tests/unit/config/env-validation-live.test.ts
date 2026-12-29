import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { validateEnvironment } from '@/lib/config/env-validation'

describe('checking the settings at start-up', () => {
  beforeEach(() => {
    vi.stubEnv('KEYWORD_API_PROVIDER', 'mock')
    vi.stubEnv('NODE_ENV', 'test')
  })
  afterEach(() => vi.unstubAllEnvs())
  const set = (values: Record<string, string>) =>
    Object.entries(values).forEach(([k, v]) => vi.stubEnv(k, v))

  it.each([
    [{ KEYWORD_API_PROVIDER: 'google-ads' }, /GOOGLE_ADS_CLIENT_ID/],
    [{ KEYWORD_API_PROVIDER: 'dataforseo' }, /DATAFORSEO_API_LOGIN/],
    [{ KEYWORD_API_PROVIDER: 'bing' }, /KEYWORD_API_PROVIDER/],
    [{ RATE_LIMIT_HMAC_SECRET: 'short' }, /RATE_LIMIT_HMAC_SECRET/],
    [{ NODE_ENV: 'production' }, /RATE_LIMIT_HMAC_SECRET is required/],
    [
      { NODE_ENV: 'production', RATE_LIMIT_HMAC_SECRET: 'x'.repeat(32) },
      /TRUST_PROXY must be true/,
    ],
  ])('refuses %o', (values, message) => {
    set(values as Record<string, string>)
    expect(() => validateEnvironment()).toThrow(message)
  })

  it('accepts a complete production set-up, or none for local use', () => {
    expect(validateEnvironment().KEYWORD_API_PROVIDER).toBe('mock')
    set({
      NODE_ENV: 'production',
      RATE_LIMIT_HMAC_SECRET: 'x'.repeat(32),
      RATE_LIMIT_TRUST_PROXY: 'true',
      RATE_LIMIT_REQUESTS_PER_HOUR: '3',
      KEYWORD_API_PROVIDER: 'dataforseo',
      DATAFORSEO_API_LOGIN: 'a',
      DATAFORSEO_API_PASSWORD: 'b',
    })
    expect(validateEnvironment().RATE_LIMIT_REQUESTS_PER_HOUR).toBe(3)
  })
})
