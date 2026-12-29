import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchWithCsrf } from '@/lib/utils/csrf'

afterEach(() => vi.unstubAllGlobals())

describe('sending the forgery-protection token', () => {
  const sent = vi.fn((_url: string, _options?: { headers?: object }) =>
    Promise.resolve(new Response())
  )
  it('goes with changes, not with reads', async () => {
    vi.stubGlobal('fetch', sent)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await fetchWithCsrf('/x', { method: 'post', headers: { a: 'b' } })
    expect(sent.mock.lastCall![1]!.headers).toEqual({ a: 'b' })
    document.cookie = 'other=1'
    document.cookie = 'csrf-token=a%20b'
    await fetchWithCsrf('/x', { method: 'post', headers: { a: 'b' } })
    expect(sent.mock.lastCall![1]!.headers).toEqual({
      a: 'b',
      'X-CSRF-Token': 'a b',
    })
    await fetchWithCsrf('/x')
    expect(sent.mock.lastCall![1]!.headers).toBeUndefined()
  })
})
