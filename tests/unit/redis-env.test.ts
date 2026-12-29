import { describe, expect, it } from 'vitest'
import { redisCredentials } from '@/lib/config/redis-env'

const typed = {
  UPSTASH_REDIS_REST_URL: 'https://typed.example',
  UPSTASH_REDIS_REST_TOKEN: 'typed',
}

describe('Redis settings', () => {
  it('prefers the pair Vercel keeps current', () => {
    expect(
      redisCredentials({
        ...typed,
        KV_REST_API_URL: 'https://vercel.example',
        KV_REST_API_TOKEN: 'managed',
      })
    ).toEqual({ url: 'https://vercel.example', token: 'managed' })
  })

  it('never mixes half of one pair with half of the other', () => {
    expect(
      redisCredentials({ ...typed, KV_REST_API_URL: 'https://vercel.example' })
    ).toEqual({ url: 'https://typed.example', token: 'typed' })
  })

  it('has nothing to give when neither is set', () => {
    expect(redisCredentials({})).toEqual({ url: undefined, token: undefined })
  })
})
