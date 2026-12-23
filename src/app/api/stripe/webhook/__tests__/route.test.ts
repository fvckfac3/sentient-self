/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma')
jest.mock('next/headers', () => ({
  headers: jest.fn(),
}))
jest.mock('@/lib/stripe', () => ({
  stripe: {
    webhooks: { constructEvent: jest.fn() },
    subscriptions: { retrieve: jest.fn() },
  },
  // Same rule as src/lib/stripe.ts: the tier comes from the subscription's price
  tierForSubscription: (subscription: { items: { data: Array<{ price: { id: string } }> } }) => {
    const ids = subscription.items.data.map((item) => item.price.id)
    if (ids.includes('price_institution_456')) return 'INSTITUTION'
    if (ids.includes('price_premium_123')) return 'PREMIUM'
    return 'FREE'
  },
}))

const institutionItems = { data: [{ price: { id: 'price_institution_456' } }] }

import { headers } from 'next/headers'
import { stripe } from '@/lib/stripe'
import { prisma } from '@/lib/prisma'
import { POST } from '../route'

const mockedHeaders = headers as jest.Mock
const mockedConstructEvent = stripe.webhooks.constructEvent as jest.Mock
const mockedRetrieveSubscription = stripe.subscriptions.retrieve as jest.Mock
const mockedPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock; update: jest.Mock }
}

function makeRequest(body: string) {
  return { text: async () => body } as any
}

beforeEach(() => {
  jest.clearAllMocks()
  mockedHeaders.mockReturnValue({ get: () => 'sig_test' })
})

it('returns 400 when the Stripe signature is missing', async () => {
  mockedHeaders.mockReturnValue({ get: () => null })

  const res = await POST(makeRequest('{}'))

  expect(res.status).toBe(400)
})

it('returns 400 when signature verification fails', async () => {
  mockedConstructEvent.mockImplementation(() => {
    throw new Error('bad signature')
  })

  const res = await POST(makeRequest('{}'))

  expect(res.status).toBe(400)
})

it('grants the institution tier on checkout completion when the subscription has the institution price', async () => {
  mockedConstructEvent.mockReturnValue({
    type: 'checkout.session.completed',
    data: {
      object: {
        metadata: { userId: 'user-1', plan: 'institution' },
        customer: 'cus_1',
        subscription: 'sub_1',
      },
    },
  })
  mockedRetrieveSubscription.mockResolvedValue({ id: 'sub_1', items: institutionItems })
  mockedPrisma.user.update.mockResolvedValue({})

  const res = await POST(makeRequest('{}'))

  expect(res.status).toBe(200)
  expect(mockedPrisma.user.update).toHaveBeenCalledWith({
    where: { id: 'user-1' },
    data: {
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      subscriptionTier: 'INSTITUTION',
    },
  })
})

it('keeps the institution tier on subscription.updated instead of defaulting to premium', async () => {
  // Regression test: renewal and status-change events must not downgrade an
  // institution subscriber to PREMIUM. The tier comes from the subscription's price.
  mockedConstructEvent.mockReturnValue({
    type: 'customer.subscription.updated',
    data: {
      object: {
        id: 'sub_1',
        customer: 'cus_1',
        status: 'active',
        items: institutionItems,
        metadata: { userId: 'user-1', plan: 'institution' },
      },
    },
  })
  mockedPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' })
  mockedPrisma.user.update.mockResolvedValue({})

  const res = await POST(makeRequest('{}'))

  expect(res.status).toBe(200)
  expect(mockedPrisma.user.update).toHaveBeenCalledWith({
    where: { id: 'user-1' },
    data: {
      stripeSubscriptionId: 'sub_1',
      subscriptionTier: 'INSTITUTION',
    },
  })
})

it('downgrades to FREE when a subscription is canceled', async () => {
  mockedConstructEvent.mockReturnValue({
    type: 'customer.subscription.updated',
    data: {
      object: {
        id: 'sub_1',
        customer: 'cus_1',
        status: 'canceled',
        metadata: { userId: 'user-1', plan: 'institution' },
      },
    },
  })
  mockedPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' })
  mockedPrisma.user.update.mockResolvedValue({})

  const res = await POST(makeRequest('{}'))

  expect(res.status).toBe(200)
  expect(mockedPrisma.user.update).toHaveBeenCalledWith({
    where: { id: 'user-1' },
    data: {
      stripeSubscriptionId: 'sub_1',
      subscriptionTier: 'FREE',
    },
  })
})

it('downgrades to FREE on subscription deletion', async () => {
  mockedConstructEvent.mockReturnValue({
    type: 'customer.subscription.deleted',
    data: {
      object: { id: 'sub_1', customer: 'cus_1' },
    },
  })
  mockedPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' })
  mockedPrisma.user.update.mockResolvedValue({})

  const res = await POST(makeRequest('{}'))

  expect(res.status).toBe(200)
  expect(mockedPrisma.user.update).toHaveBeenCalledWith({
    where: { id: 'user-1' },
    data: {
      stripeSubscriptionId: null,
      subscriptionTier: 'FREE',
    },
  })
})
