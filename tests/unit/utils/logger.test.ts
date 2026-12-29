// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllEnvs())

async function loggerIn(env: string) {
  vi.stubEnv('NODE_ENV', env)
  vi.stubEnv('VITEST', '')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
  vi.resetModules()
  const out: string[] = []
  for (const level of ['info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, level).mockImplementation((...a) => {
      out.push(`${level} ${a[0]}`)
    })
  const { logger } = await import('@/lib/utils/logger')
  logger.info('a', { module: 'M' })
  logger.warn('b')
  logger.error('c', new Error('x'), { module: 'M' })
  logger.debug('d', { module: 'M' })
  return out
}

it('says which part of the app is talking, and keeps debug out of production', async () => {
  expect(await loggerIn('development')).toEqual([
    'info [M] a',
    'warn  b',
    'error [M] c',
    'debug [M] d',
  ])
  expect(await loggerIn('production')).toHaveLength(3)
})
