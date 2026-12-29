// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { resolveCheckoutOrigin } from '@/lib/utils/checkout-origin'
import { fetchWithTimeout } from '@/lib/utils/fetch-with-timeout'
import { readJsonWithLimit } from '@/lib/utils/request'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('where checkout sends people back to', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://k.example/path')
    vi.stubEnv('VERCEL_URL', 'k.vercel.app')
  })
  const back = (origin?: string) =>
    resolveCheckoutOrigin(
      new NextRequest('http://localhost', {
        headers: origin ? { origin } : {},
      })
    )
  it('only ever our own sites', () => {
    expect(back('https://k.vercel.app')).toBe('https://k.vercel.app')
    expect(back('https://evil.example')).toBe('https://k.example')
    expect(back('not a url')).toBe('https://k.example')
    expect(back()).toBe('https://k.example')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '')
    vi.stubEnv('VERCEL_URL', '')
    expect(back('https://evil.example')).toBe('http://localhost:3000')
  })
})

describe('requests that never answer', () => {
  it('are given up on', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      (_: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_ok, no) =>
          signal.addEventListener('abort', () =>
            no(Object.assign(new Error('x'), { name: 'AbortError' }))
          )
        )
    )
    const result = expect(fetchWithTimeout('/x', {}, 50)).rejects.toThrow(
      'timeout after 50ms'
    )
    await vi.advanceTimersByTimeAsync(50)
    await result
  })
})

describe('reading what people send', () => {
  const read = (body?: string, headers = {}, max = 20) =>
    readJsonWithLimit(
      new NextRequest('http://localhost', { method: 'POST', body, headers }),
      max
    )
  it('takes JSON up to the limit and nothing else', async () => {
    expect(await read('{"a":1}')).toEqual({ a: 1 })
    expect(await read()).toEqual({})
    await expect(read('{oops')).rejects.toMatchObject({ status: 400 })
    await expect(read('"' + 'x'.repeat(30) + '"')).rejects.toMatchObject({
      status: 413,
    })
    await expect(read('{}', { 'content-length': '999' })).rejects.toMatchObject(
      { status: 413 }
    )
  })
})
