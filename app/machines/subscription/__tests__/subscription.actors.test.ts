import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

// The one stub: CI has no Stripe key. The route and the database are real.
vi.mock('@/services/stripe', () => ({ stripe: {} }))

import { RouterContextProvider } from 'react-router'
import { createActor, toPromise, type AnyActorLogic } from 'xstate'
import type { RouteConfigEntry } from '@react-router/dev/routes'
import routes from '@/routes'
import { action, loader } from '@/routes/api/subscription'
import { prisma } from '@/services/db'
import { wipeTestUsers } from '@/services/__tests__/helpers/wipe-test-users'
import { sessionContext } from '@/services/middleware/context'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import {
  cancelSubscriptionActor,
  fetchSubscriptionActor,
  updateSubscriptionActor,
} from '../subscription.actors'

/**
 * What the actors send must be what `/api/subscription` takes. They once named
 * another address and another payload, so every call failed. `fetch` hands the
 * request to the route's own handlers. Needs a live database (CI provides one).
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const userId = uid('User')
const driveId = uid('Drive')
const planId = uid('StoragePlan')
// The three limits are unique together.
const storageLimit = 1_000_000_000 + Math.floor(Math.random() * 1_000_000)

const address = `/${(routes as RouteConfigEntry[]).find((r) => r.file === 'routes/api/subscription.ts')?.path}`

/** Stands in for the network: the signed-in user's request, answered as React Router would. */
async function network(input: string, init?: RequestInit) {
  const request = new Request(new URL(input, 'http://localhost'), init)
  if (new URL(request.url).pathname !== address) return new Response('Not Found', { status: 404 })
  const context = new RouterContextProvider()
  context.set(sessionContext, { user: { id: userId, driveId } } as never)
  const handler = request.method === 'GET' ? loader : action
  const answer = await Promise.resolve(handler({ request, params: {}, context } as never)).catch((thrown) => thrown)
  return Response.json(answer.data, answer.init ?? undefined)
}

const run = (logic: AnyActorLogic, input?: unknown) => toPromise(createActor(logic, { input }).start())

beforeAll(async () => {
  await prisma.user.create({ data: { id: userId, name: 'Plan', email: `${userId}@test.local`, emailVerified: true } })
  await prisma.drive.create({ data: { id: driveId, ownerId: userId } })
  await prisma.storagePlan.create({
    data: {
      id: planId,
      name: 'Actor test',
      tag: `actors-${planId}`,
      type: 'custom',
      storageLimit,
      workspaceLimit: 1,
      memberLimit: 1,
      features: [],
    },
  })
  vi.stubGlobal('fetch', network)
})

afterAll(async () => {
  vi.unstubAllGlobals()
  await prisma.subscription.deleteMany({ where: { ownerId: userId } })
  await wipeTestUsers([userId])
  await prisma.storagePlan.deleteMany({ where: { id: planId } })
})

describe('the subscription actors against /api/subscription', () => {
  it('reads none, picks a plan, reads it back and cancels it', async () => {
    expect(await run(fetchSubscriptionActor)).toBeNull()

    expect(await run(updateSubscriptionActor, { storagePlanId: planId })).toMatchObject({ id: planId, storageLimit })
    expect(await run(fetchSubscriptionActor)).toMatchObject({ storagePlanId: planId, storagePlan: { storageLimit } })

    await run(cancelSubscriptionActor)
    expect(await run(fetchSubscriptionActor)).toBeNull()
    expect(await prisma.subscription.findFirst({ where: { ownerId: userId } })).toMatchObject({ status: 'canceled' })
  })

  it("fails with the route's own words", async () => {
    // The case above left no active subscription.
    await expect(run(cancelSubscriptionActor)).rejects.toThrow(
      'The specified subscription could not be found.'
    )
  })
})
