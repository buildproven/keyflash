import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeRedis } from '../../helpers/fake-redis'

const redis = new FakeRedis()
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn().mockImplementation(function MockRedis() {
    return redis
  }),
}))
vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io')
vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'fake')

const { SavedSearchesService, ServiceOperationError, ServiceUnavailableError } =
  await import('@/lib/saved-searches/saved-searches-service')

const service = new SavedSearchesService()
const input = (name: string) => ({
  name,
  searchParams: {
    keywords: ['trail shoes', 'road shoes'],
    location: 'US',
    matchType: 'phrase' as const,
  },
})

describe('saved searches, against a working database', () => {
  beforeEach(() => redis.reset())

  it('saves, finds, renames, runs and deletes a search', async () => {
    const made = (await service.createSavedSearch('u1', input('Shoes')))!
    expect(await service.getSavedSearch('u1', made.id)).toEqual(made)
    expect(redis.ttl.get(`saved-search:u1:${made.id}`)).toBe(365 * 24 * 60 * 60)

    const renamed = await service.updateSavedSearch('u1', made.id, {
      name: 'Boots',
    })
    expect(renamed).toMatchObject({
      name: 'Boots',
      searchParams: made.searchParams,
    })
    expect(await service.updateLastRun('u1', made.id)).toBe(true)
    expect(
      (await service.getSavedSearch('u1', made.id))!.metadata.lastRunAt
    ).toBeTruthy()

    expect(await service.deleteSavedSearch('u1', made.id)).toBe(true)
    expect(await service.getSavedSearch('u1', made.id)).toBeNull()
    expect(await service.deleteSavedSearch('u1', made.id)).toBe(false)
  })

  it("never shows one person another person's searches", async () => {
    const mine = (await service.createSavedSearch('u1', input('Mine')))!
    expect(await service.getSavedSearch('u2', mine.id)).toBeNull()
    expect(await service.listSavedSearches('u2')).toEqual([])
    expect(await service.deleteSavedSearch('u2', mine.id)).toBe(false)
    expect(await service.getSavedSearch('u1', mine.id)).not.toBeNull()
  })

  it('lists the newest first and skips ones that have expired', async () => {
    vi.useFakeTimers()
    vi.setSystemTime('2026-01-01T00:00:00Z')
    const old = (await service.createSavedSearch('u1', input('Old')))!
    vi.setSystemTime('2026-01-02T00:00:00Z')
    await service.createSavedSearch('u1', input('New'))
    const gone = (await service.createSavedSearch('u1', input('Gone')))!
    redis.store.delete(`saved-search:u1:${gone.id}`)
    expect((await service.listSavedSearches('u1')).map(s => s.name)).toEqual([
      'New',
      'Old',
    ])
    vi.setSystemTime('2026-01-03T00:00:00Z')
    await service.updateSavedSearch('u1', old.id, { description: 'again' })
    const [first] = await service.listSavedSearches('u1')
    expect(first).toMatchObject({ name: 'Old', keywordCount: 2 })
    vi.useRealTimers()
  })

  it('stops at 50, and deleting one makes room', async () => {
    const ids: string[] = []
    for (let i = 0; i < 50; i++)
      ids.push((await service.createSavedSearch('u1', input(`${i}`)))!.id)
    expect(await service.createSavedSearch('u1', input('51st'))).toBeNull()
    expect(await service.listSavedSearches('u1')).toHaveLength(50)
    await service.deleteSavedSearch('u1', ids[0]!)
    expect(await service.createSavedSearch('u1', input('51st'))).not.toBeNull()
  })

  it('says so when a search does not exist', async () => {
    expect(
      await service.updateSavedSearch('u1', 'nope', { name: 'x' })
    ).toBeNull()
    expect(await service.updateLastRun('u1', 'nope')).toBe(false)
  })
})

describe('saved searches, when the database fails', () => {
  beforeEach(() => redis.reset())

  it('gives the slot back if the search itself could not be stored', async () => {
    redis.broken.add('set')
    await expect(
      service.createSavedSearch('u1', input('Lost'))
    ).rejects.toBeInstanceOf(ServiceOperationError)
    redis.broken.clear()
    expect(await redis.scard('saved-searches:u1')).toBe(0)
  })

  it('reports each failed operation by name', async () => {
    const made = (await service.createSavedSearch('u1', input('Shoes')))!
    const cases: [string, string, () => Promise<unknown>][] = [
      ['sadd', 'create', () => service.createSavedSearch('u1', input('x'))],
      ['get', 'get', () => service.getSavedSearch('u1', made.id)],
      ['smembers', 'list', () => service.listSavedSearches('u1')],
      [
        'set',
        'update',
        () => service.updateSavedSearch('u1', made.id, { name: 'y' }),
      ],
      [
        'get',
        'get',
        () => service.updateSavedSearch('u1', made.id, { name: 'y' }),
      ],
      ['set', 'updateLastRun', () => service.updateLastRun('u1', made.id)],
      ['get', 'get', () => service.updateLastRun('u1', made.id)],
      ['srem', 'delete', () => service.deleteSavedSearch('u1', made.id)],
    ]
    for (const [command, operation, call] of cases) {
      redis.broken.clear()
      redis.broken.add(command)
      await expect(call(), `${command} during ${operation}`).rejects.toEqual(
        expect.objectContaining({ name: 'ServiceOperationError', operation })
      )
    }
  })

  it('refuses damaged records instead of passing them on', async () => {
    redis.store.set('saved-search:u1:bad', { id: 'bad', name: '' })
    await expect(service.getSavedSearch('u1', 'bad')).rejects.toBeInstanceOf(
      ServiceOperationError
    )
  })

  it('refuses every call when no database is set up', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
    const off = new SavedSearchesService()
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io')
    expect(off.isAvailable()).toBe(false)
    for (const call of [
      () => off.createSavedSearch('u', input('x')),
      () => off.getSavedSearch('u', 'x'),
      () => off.listSavedSearches('u'),
      () => off.updateSavedSearch('u', 'x', {}),
      () => off.deleteSavedSearch('u', 'x'),
      () => off.updateLastRun('u', 'x'),
    ])
      await expect(call()).rejects.toBeInstanceOf(ServiceUnavailableError)
  })
})
