import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RedisRateLimiter,
  assertRateLimitRuntimeReady,
} from '@/lib/rate-limit/redis-rate-limiter'

const config = { requestsPerHour: 1, enabled: true }
const from = (headers: Record<string, string>) =>
  new Request('http://localhost', { headers })

describe('telling visitors apart', () => {
  beforeEach(() => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '')
    vi.stubEnv('RATE_LIMIT_HMAC_SECRET', 'x'.repeat(32))
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true')
  })
  afterEach(() => vi.unstubAllEnvs())

  /** Do these two share one allowance? The limit is 1, so a second hit is refused. */
  const shared = async (a: string, b: string) => {
    const limiter = new RedisRateLimiter()
    await limiter.checkRateLimit(from({ 'x-real-ip': a }), config)
    return !(await limiter.checkRateLimit(from({ 'x-real-ip': b }), config))
      .allowed
  }

  it('gives each valid address its own allowance', async () => {
    expect(await shared('1.2.3.4', '1.2.3.5')).toBe(false)
    expect(await shared('1.2.3.4', '1.2.3.4')).toBe(true)
    expect(await shared('2606:4700::1', '2606:4700::2')).toBe(false)
  })

  it.each(['999.1.1.1', '01.2.3.4', 'nonsense', '12345::1', 'zz::1'])(
    'does not let a made-up address (%s) buy a fresh allowance',
    async fake => expect(await shared('also nonsense', fake)).toBe(true)
  )

  it('ignores private addresses in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const limiter = new RedisRateLimiter() as unknown as {
      getTrustedClientIp(r: Request): string | null
    }
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '192.168.1.1',
      '172.16.0.1',
      '169.254.1.1',
      '0.0.0.0',
      '::1',
      '::',
      'fc00::1',
      'fd00::1',
      'fe80::1',
      '::ffff:1',
    ])
      expect(
        limiter.getTrustedClientIp(from({ 'x-real-ip': ip })),
        ip
      ).toBeNull()
    expect(
      limiter.getTrustedClientIp(
        from({
          'x-real-ip': '10.0.0.1',
          'x-forwarded-for': '8.8.8.8, 10.0.0.1',
        })
      )
    ).toBe('8.8.8.8')
  })

  it('starts a new allowance when the hour is up', async () => {
    vi.useFakeTimers()
    const limiter = new RedisRateLimiter()
    const visitor = from({ 'x-real-ip': '1.2.3.4' })
    await limiter.checkRateLimit(visitor, config)
    vi.advanceTimersByTime(3_600_001)
    expect((await limiter.checkRateLimit(visitor, config)).allowed).toBe(true)
    vi.useRealTimers()
  })

  it('needs no set-up to run locally, but insists on a secret in production', async () => {
    vi.stubEnv('RATE_LIMIT_HMAC_SECRET', '')
    const visitor = from({ 'x-real-ip': '1.2.3.4' })
    const local = new RedisRateLimiter()
    expect((await local.checkRateLimit(visitor, config)).allowed).toBe(true)
    expect((await local.checkRateLimit(visitor, config)).allowed).toBe(false)
    vi.stubEnv('NODE_ENV', 'production')
    await expect(
      new RedisRateLimiter().checkRateLimit(visitor, config)
    ).rejects.toThrow(/RATE_LIMIT_HMAC_SECRET/)
  })

  it('will not start in production with a weak secret or no database', () => {
    const check = () => assertRateLimitRuntimeReady({ isProduction: true })
    expect(check).toThrow(/Redis/)
    vi.stubEnv('RATE_LIMIT_HMAC_SECRET', 'short')
    expect(check).toThrow(/at least 32/)
  })
})
