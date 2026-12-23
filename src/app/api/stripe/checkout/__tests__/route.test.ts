/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma')
jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}))
jest.mock('@/lib/stripe', () => ({
  stripe: { checkout: { sessions: { create: jest.fn() } } },
  getOrCreateStripeCustomer: jest.fn(),
  priceIdForPlan: (plan: unknown) =>
    plan === 'premium' ? 'price_premium_123' : plan === 'institution' ? 'price_institution_456' : undefined,
}))

import { getServerSession } from 'next-auth'
import { stripe, getOrCreateStripeCustomer } from '@/lib/stripe'
import { POST } from '../route'

const mockedGetServerSession = getServerSession as jest.Mock
const mockedCreate = stripe.checkout.sessions.create as jest.Mock
const mockedGetOrCreateCustomer = getOrCreateStripeCustomer as jest.Mock

function makeRequest(body: unknown) {
  return {
    headers: new Headers(),
    json: async () => body,
  } as any
}

beforeEach(() => {
  jest.clearAllMocks()
  mockedGetServerSession.mockResolvedValue({ user: { id: 'user-1', email: 'a@b.com' } })
  mockedGetOrCreateCustomer.mockResolvedValue('cus_1')
  mockedCreate.mockResolvedValue({ id: 'cs_1', url: 'https://stripe.test/checkout' })
})

it('returns 401 when there is no session', async () => {
  mockedGetServerSession.mockResolvedValue(null)

  const res = await POST(makeRequest({ plan: 'premium' }))

  expect(res.status).toBe(401)
})

it('ignores a client-supplied priceId and charges the configured price for the plan', async () => {
  const res = await POST(makeRequest({ priceId: 'price_totally_made_up', plan: 'premium' }))

  expect(res.status).toBe(200)
  const call = mockedCreate.mock.calls[0][0]
  expect(call.line_items[0].price).toBe('price_premium_123')
  expect(call.metadata.plan).toBe('premium')
})

it('rejects an unknown plan name without creating a checkout session', async () => {
  const res = await POST(makeRequest({ priceId: 'price_premium_123', plan: 'anything-a-client-could-type' }))

  expect(res.status).toBe(400)
  expect(mockedCreate).not.toHaveBeenCalled()
})

it('creates a checkout session for a known plan name and stamps plan onto subscription metadata', async () => {
  const res = await POST(makeRequest({ plan: 'institution' }))

  expect(res.status).toBe(200)
  const call = mockedCreate.mock.calls[0][0]
  expect(call.line_items[0].price).toBe('price_institution_456')
  expect(call.metadata.plan).toBe('institution')
  // Regression guard: subscription-level metadata must carry the plan too, so that
  // customer.subscription.updated webhooks (which only see the subscription, not the
  // checkout session) can still resolve the correct tier.
  expect(call.subscription_data.metadata.plan).toBe('institution')
  expect(call.subscription_data.metadata.userId).toBe('user-1')
})

it('returns 500 when Stripe session creation fails', async () => {
  mockedCreate.mockRejectedValue(new Error('stripe down'))

  const res = await POST(makeRequest({ plan: 'premium' }))

  expect(res.status).toBe(500)
})
