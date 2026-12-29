/** Signed Stripe events through the real route, the real signature check and the real user service. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import Stripe from 'stripe'
import { FakeRedis } from '../../helpers/fake-redis'

const redis = new FakeRedis()
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn().mockImplementation(function MockRedis() {
    return redis
  }),
}))
const SECRET = 'whsec_test_secret'
vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io')
vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'fake')
vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fake')
vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET)
vi.stubEnv('BILLING_ENABLED', 'true')

const { POST } = await import('@/app/api/webhooks/stripe/route')
const { userService } = await import('@/lib/user/user-service')
const stripe = new Stripe('sk_test_fake')

let next = 0
function send(
  type: string,
  object: object,
  { id = `evt_${++next}`, secret = SECRET } = {}
) {
  const payload = JSON.stringify({
    id,
    object: 'event',
    type,
    data: { object },
  })
  return POST(
    new NextRequest('http://localhost/api/webhooks/stripe', {
      method: 'POST',
      body: payload,
      headers: {
        'stripe-signature': stripe.webhooks.generateTestHeaderString({
          payload,
          secret,
        } as Parameters<typeof stripe.webhooks.generateTestHeaderString>[0]),
      },
    })
  )
}
const checkout = (over: object = {}) => ({
  id: 'cs_1',
  object: 'checkout.session',
  customer: 'cus_1',
  subscription: 'sub_1',
  customer_email: 'pat@example.com',
  metadata: { clerkUserId: 'u1' },
  ...over,
})
const subscription = (status: string, over: object = {}) => ({
  id: 'sub_1',
  object: 'subscription',
  customer: 'cus_1',
  status,
  ...over,
})
const tier = async () => {
  const user = (await userService.getUser('u1'))!
  return `${user.tier} ${user.subscriptionStatus ?? '-'}`
}

describe('paying for Pro', () => {
  beforeEach(async () => {
    redis.reset()
    vi.stubEnv('BILLING_ENABLED', 'true')
    await userService.getOrCreateUser('u1', 'Pat@Example.com')
  })

  it('upgrades on checkout, then follows the subscription to its end', async () => {
    expect(await tier()).toBe('trial -')
    expect((await send('checkout.session.completed', checkout())).status).toBe(
      200
    )
    expect(await tier()).toBe('pro active')
    await send('customer.subscription.created', subscription('active'))
    expect(await tier()).toBe('pro active')
    await send('customer.subscription.updated', subscription('past_due'))
    expect(await tier()).toBe('pro past_due')
    await send('customer.subscription.updated', subscription('active'))
    expect(await tier()).toBe('pro active')
    await send('customer.subscription.updated', subscription('unpaid'))
    expect(await tier()).toBe('trial canceled')
    await send('customer.subscription.updated', subscription('active'))
    await send('customer.subscription.deleted', subscription('canceled'))
    expect(await tier()).toBe('trial canceled')
  })

  it('finds the buyer by email when the checkout has no user ID', async () => {
    await send('checkout.session.completed', checkout({ metadata: {} }))
    expect(await tier()).toBe('pro active')
  })

  it('reads the customer whether Stripe sends an ID or the whole record', async () => {
    await send(
      'checkout.session.completed',
      checkout({ customer: { id: 'cus_1', email: null } })
    )
    await send(
      'customer.subscription.updated',
      subscription('past_due', { customer: { id: 'cus_1' } })
    )
    expect(await tier()).toBe('pro past_due')
  })

  it('handles each event once', async () => {
    await send('checkout.session.completed', checkout(), { id: 'evt_same' })
    await send('customer.subscription.deleted', subscription('canceled'))
    const again = await send('checkout.session.completed', checkout(), {
      id: 'evt_same',
    })
    expect(await again.json()).toMatchObject({ duplicate: true })
    expect(await tier()).toBe('trial canceled')
  })

  it.each(['exists', 'set', 'get'])(
    'a database failure on "%s" asks Stripe to retry, and the retry upgrades them',
    async command => {
      redis.broken.add(command)
      const first = await send('checkout.session.completed', checkout(), {
        id: 'evt_retry',
      })
      expect(first.status).toBe(503)
      redis.broken.clear()
      expect(await tier()).toBe('trial -')
      const retry = await send('checkout.session.completed', checkout(), {
        id: 'evt_retry',
      })
      expect(await retry.json()).toEqual({ received: true })
      expect(await tier()).toBe('pro active')
    }
  )

  it('any other failure can be retried too', async () => {
    const boom = vi
      .spyOn(userService, 'upgradeToProTier')
      .mockRejectedValueOnce(new Error('unexpected'))
    const first = await send('checkout.session.completed', checkout(), {
      id: 'evt_boom',
    })
    expect(first.status).toBe(500)
    boom.mockRestore()
    await send('checkout.session.completed', checkout(), { id: 'evt_boom' })
    expect(await tier()).toBe('pro active')
  })

  it('still answers if undoing the mark fails as well', async () => {
    redis.broken.add('get').add('del')
    const response = await send('checkout.session.completed', checkout())
    expect(response.status).toBe(503)
  })

  it('accepts events that change nothing', async () => {
    const quiet: [string, object][] = [
      ['checkout.session.completed', checkout({ customer: null })],
      ['checkout.session.completed', checkout({ subscription: null })],
      [
        'checkout.session.completed',
        checkout({ metadata: null, customer_email: 'who@example.com' }),
      ],
      [
        'customer.subscription.created',
        subscription('active', { customer: 'cus_x' }),
      ],
      ['customer.subscription.created', subscription('trialing')],
      [
        'customer.subscription.updated',
        subscription('active', { customer: 'cus_x' }),
      ],
      ['customer.subscription.updated', subscription('paused')],
      [
        'customer.subscription.deleted',
        subscription('canceled', { customer: 'cus_x' }),
      ],
      ['invoice.paid', { id: 'in_1' }],
    ]
    for (const [type, object] of quiet)
      expect((await send(type, object)).status, type).toBe(200)
    expect(await tier()).toBe('trial -')
  })

  it('refuses forged, unsigned and unconfigured requests', async () => {
    const forged = await send('checkout.session.completed', checkout(), {
      secret: 'whsec_wrong',
    })
    expect(forged.status).toBe(400)
    const unsigned = new NextRequest('http://localhost/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    })
    expect((await POST(unsigned)).status).toBe(400)
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '')
    expect((await send('invoice.paid', {})).status).toBe(500)
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET)
    vi.stubEnv('BILLING_ENABLED', '')
    expect((await send('invoice.paid', {})).status).toBe(503)
    expect(await tier()).toBe('trial -')
  })
})
