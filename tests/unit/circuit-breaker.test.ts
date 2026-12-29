import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CircuitBreakerError,
  createAPICircuitBreaker,
} from '@/lib/circuit-breaker/circuit-breaker'

const ok = async () => 'ok'
const fail = async () => {
  throw new Error('down')
}

describe('circuit breaker', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const trip = async () => {
    const breaker = createAPICircuitBreaker('test')
    for (let i = 0; i < 5; i++)
      await expect(breaker.execute(fail)).rejects.toThrow('down')
    return breaker
  }

  it('opens after 5 failures and stops calling the service', async () => {
    const breaker = await trip()
    const call = vi.fn(ok)
    await expect(breaker.execute(call)).rejects.toBeInstanceOf(
      CircuitBreakerError
    )
    expect(call).not.toHaveBeenCalled()
    expect(breaker.isHealthy()).toBe(false)
    expect(breaker.getStats()).toMatchObject({
      state: 'OPEN',
      totalRequests: 6,
      totalFailures: 5,
    })
  })

  it('closes after two good calls once the wait is over', async () => {
    const breaker = await trip()
    vi.advanceTimersByTime(60_000)
    expect(await breaker.execute(ok)).toBe('ok')
    expect(breaker.getStats().state).toBe('HALF_OPEN')
    await breaker.execute(ok)
    expect(breaker.getStats()).toMatchObject({ state: 'CLOSED', failures: 0 })
  })

  it('opens again at once if the recovery attempt fails', async () => {
    const breaker = await trip()
    vi.advanceTimersByTime(60_001) // the old failures no longer count
    await expect(breaker.execute(fail)).rejects.toThrow('down')
    expect(breaker.getStats().state).toBe('OPEN')
    await expect(breaker.execute(ok)).rejects.toBeInstanceOf(
      CircuitBreakerError
    )
  })

  it('ignores failures that are far apart, or followed by a success', async () => {
    const breaker = createAPICircuitBreaker('test')
    for (let i = 0; i < 10; i++) {
      await expect(breaker.execute(fail)).rejects.toThrow('down')
      vi.advanceTimersByTime(20_000)
    }
    expect(breaker.isHealthy()).toBe(true)
    await breaker.execute(ok)
    expect(breaker.getStats().failures).toBe(0)
  })

  it('can be reset by hand', async () => {
    const breaker = await trip()
    breaker.reset()
    expect(await breaker.execute(ok)).toBe('ok')
  })
})
