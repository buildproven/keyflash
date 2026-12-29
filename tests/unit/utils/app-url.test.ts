import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAppUrl } from '@/lib/utils/app-url'

describe('app address', () => {
  afterEach(() => vi.unstubAllEnvs())
  it.each([
    ['development', '', '', 'http://localhost:3000'],
    ['development', 'http://my.test', '', 'http://my.test'],
    ['production', 'https://k.example', 'x.vercel.app', 'https://k.example'],
    ['production', '', 'x.vercel.app', 'https://x.vercel.app'],
    ['production', '', '', 'http://localhost:3000'],
    ['production', 'http://k.example', 'x.vercel.app', 'https://x.vercel.app'],
    ['production', 'not a url', 'x.vercel.app', 'https://x.vercel.app'],
  ])('%s, set to "%s", Vercel "%s": %s', (env, app, vercel, expected) => {
    vi.stubEnv('NODE_ENV', env)
    vi.stubEnv('NEXT_PUBLIC_APP_URL', app)
    vi.stubEnv('VERCEL_URL', vercel)
    expect(getAppUrl()).toBe(expected)
  })
})
