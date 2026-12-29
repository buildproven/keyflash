// @vitest-environment node
/** Paid limits through the real route and user service. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeRedis } from '../../helpers/fake-redis'

const redis = new FakeRedis()
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn().mockImplementation(function MockRedis() {
    return redis
  }),
}))
const auth = vi.fn()
vi.mock('@clerk/nextjs/server', () => ({ auth: () => auth() }))
vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io')
vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'fake')
vi.stubEnv('RATE_LIMIT_ENABLED', 'false')
vi.stubEnv('BILLING_ENABLED', 'true')
vi.stubEnv('KEYWORD_API_PROVIDER', 'mock')

const { POST } = await import('@/app/api/keywords/route')
const { userService } = await import('@/lib/user/user-service')
const search = async (keywords = ['trail shoes']) => {
  const response = await POST(
    new NextRequest('http://localhost/api/keywords', {
      method: 'POST',
      body: JSON.stringify({ keywords, matchType: 'phrase', location: 'US' }),
    })
  )
  return { status: response.status, body: await response.json() }
}

describe('what each plan may search', () => {
  beforeEach(() => {
    redis.reset()
    vi.useRealTimers()
    auth.mockResolvedValue({
      userId: 'u1',
      sessionClaims: { email: 'pat@example.com' },
    })
  })

  it('asks you to sign in', async () => {
    auth.mockResolvedValue({ userId: null })
    expect((await search()).status).toBe(401)
  })

  it('a trial gets sample data, counted against 300', async () => {
    expect(await search(['a', 'b'])).toMatchObject({
      status: 200,
      body: { mockData: true },
    })
    await userService.incrementKeywordUsage('u1', 298)
    expect(await search()).toMatchObject({
      status: 429,
      body: { message: expect.stringContaining('300/300') },
    })
  })

  it('a trial that has run out is told so', async () => {
    await search()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 8 * 86_400_000 })
    expect(await search()).toMatchObject({
      status: 403,
      body: { message: expect.stringContaining('trial has expired') },
    })
  })

  it('Pro stops at 1,000 until next month', async () => {
    await search()
    await userService.upgradeToProTier('u1', 'cus_1', 'sub_1')
    expect((await search()).status).toBe(200)
    await userService.incrementKeywordUsage('u1', 1000)
    expect(await search()).toMatchObject({
      status: 429,
      body: { message: expect.stringContaining('next month') },
    })
  })

  it('a self-hosted copy with billing off searches without a database', async () => {
    vi.stubEnv('BILLING_ENABLED', 'false')
    redis.broken.add('*')
    expect((await search()).status).toBe(200)
    vi.stubEnv('BILLING_ENABLED', 'true')
  })

  it('does not hand out results it could not count', async () => {
    await search()
    redis.broken.add('incrby')
    expect((await search()).status).toBe(503)
  })
})
