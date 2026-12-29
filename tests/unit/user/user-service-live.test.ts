import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeRedis } from '../../helpers/fake-redis'

const redis = new FakeRedis()
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn().mockImplementation(function MockRedis() {
    return redis
  }),
}))
vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io')
vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'fake')
const { UserService, UserServiceOperationError, UserServiceUnavailableError } =
  await import('@/lib/user/user-service')

describe('accounts and limits, through the real service', () => {
  const users = new UserService()
  beforeEach(() => {
    redis.reset()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2026-03-10T12:00:00Z')
  })
  afterEach(() => vi.useRealTimers())

  it('starts a 7-day trial once, and finds the account again', async () => {
    const made = await users.getOrCreateUser('u1', 'Pat@Example.com')
    expect(made.trialExpiresAt.slice(0, 10)).toBe('2026-03-17')
    expect(await users.getOrCreateUser('u1', 'other@example.com')).toEqual(made)
    expect(await users.getUserByEmail('PAT@example.com')).toEqual(made)
    expect(await users.getUserByEmail('who@example.com')).toBeNull()
    expect(await users.getUserByStripeCustomerId('cus_1')).toBeNull()
    expect(redis.store.has('lock:user:u1')).toBe(false)
  })

  it('counts keywords and stops at the trial limit', async () => {
    await users.getOrCreateUser('u1', 'pat@example.com')
    expect(await users.incrementKeywordUsage('u1', 299)).toBe(299)
    expect(await users.checkKeywordLimit('u1')).toMatchObject({
      allowed: true,
      used: 299,
      limit: 300,
    })
    expect(await users.incrementKeywordUsage('u1')).toBe(300)
    expect(await users.checkKeywordLimit('u1')).toMatchObject({
      allowed: false,
    })
  })

  it('ends the trial on time, and Pro starts with a fresh count', async () => {
    await users.getOrCreateUser('u1', 'pat@example.com')
    await users.incrementKeywordUsage('u1', 300)
    vi.setSystemTime('2026-03-18T12:00:00Z')
    expect(await users.checkKeywordLimit('u1')).toMatchObject({
      allowed: false,
      trialExpired: true,
    })
    await users.upgradeToProTier('u1', 'cus_1', 'sub_1')
    expect(await users.checkKeywordLimit('u1')).toEqual({
      allowed: true,
      used: 0,
      limit: 1000,
      tier: 'pro',
      trialExpired: false,
    })
    await users.incrementKeywordUsage('u1', 1000)
    expect((await users.checkKeywordLimit('u1'))!.allowed).toBe(false)
    vi.setSystemTime('2026-04-02T12:00:00Z')
    expect((await users.checkKeywordLimit('u1'))!.allowed).toBe(true)
  })

  it('says so when there is no such account', async () => {
    expect(await users.updateUser('nope', {})).toBeNull()
    expect(await users.incrementKeywordUsage('nope')).toBeNull()
    expect(await users.checkKeywordLimit('nope')).toBeNull()
  })

  it('creates the account even if another request holds the lock', async () => {
    redis.store.set('lock:user:u1', '1')
    expect((await users.getOrCreateUser('u1', 'pat@example.com')).tier).toBe(
      'trial'
    )
  })

  it('reports database failures rather than "not found"', async () => {
    await users.getOrCreateUser('u1', 'pat@example.com')
    const cases: [string, () => Promise<unknown>][] = [
      ['get', () => users.getUser('u1')],
      ['get', () => users.getUserByEmail('pat@example.com')],
      ['get', () => users.getUserByStripeCustomerId('cus_1')],
      ['set', () => users.updateUser('u1', { tier: 'pro' })],
      ['set', () => users.getOrCreateUser('u2', 'sam@example.com')],
      ['incrby', () => users.incrementKeywordUsage('u1')],
      ['get', () => users.incrementKeywordUsage('u1')],
    ]
    for (const [command, call] of cases) {
      redis.broken.clear()
      redis.broken.add(command)
      await expect(call(), command).rejects.toBeInstanceOf(
        UserServiceOperationError
      )
    }
    redis.broken.clear()
    redis.broken.add('del') // the lock can't be released: it expires by itself
    expect((await users.getOrCreateUser('u3', 'a@example.com')).tier).toBe(
      'trial'
    )
  })

  it('refuses every call when no database is set up', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
    const off = new UserService()
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io')
    for (const call of [
      () => off.getOrCreateUser('u', 'e'),
      () => off.getUser('u'),
      () => off.getUserByEmail('e'),
      () => off.getUserByStripeCustomerId('c'),
      () => off.updateUser('u', {}),
      () => off.incrementKeywordUsage('u'),
      () => off.checkKeywordLimit('u'),
    ])
      await expect(call()).rejects.toBeInstanceOf(UserServiceUnavailableError)
  })
})
