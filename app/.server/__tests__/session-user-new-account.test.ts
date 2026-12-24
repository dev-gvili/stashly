import { afterAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/services/db'
import { withOnboardingFields } from '@/services/session-user'
import { user as uploadUser } from '@/schemas/machine.schemas'
import { getPrefixForModel, toObjectId } from '@/utils/converters'

vi.mock('@/services/stripe', () => ({ stripe: {} }))

/**
 * A new account's cached session is the row as it was before onboarding. The
 * upload panel sits on every page and parses the user with `uploadUser`, so a
 * field the refresh forgets crashes the whole app for the cache's 5 minutes.
 * Needs a live database.
 */
const id = toObjectId(getPrefixForModel('User'))
const planId = toObjectId(getPrefixForModel('StoragePlan'))

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id } })
  await prisma.storagePlan.deleteMany({ where: { id: planId } })
})

describe('withOnboardingFields for a new account', () => {
  it('fills every field the upload panel requires', async () => {
    const cached = await prisma.user.create({
      data: { id, name: 'New account', email: `${id}@example.com`, emailVerified: true },
    })
    expect(uploadUser.safeParse(cached).success).toBe(false)

    // Its own plan: CI's unit database has none.
    const plan = await prisma.storagePlan.create({
      data: {
        id: planId,
        name: 'New account test',
        tag: `new-account-${planId}`,
        type: 'custom',
        // The three limits are unique together.
        storageLimit: BigInt(1_000_000_000 + Math.floor(Math.random() * 1_000_000)),
        workspaceLimit: 1,
        memberLimit: 1,
        features: [],
      },
    })
    const subscription = await prisma.subscription.create({
      data: {
        id: toObjectId(getPrefixForModel('Subscription')),
        ownerId: id,
        storagePlanId: plan.id,
        status: 'active',
      },
    })
    await prisma.user.update({
      where: { id },
      data: {
        bucket: `stashly-new-${id}`,
        rootId: 'item_root',
        driveId: 'drv_1',
        subscriptionId: subscription.id,
        storagePlanId: plan.id,
      },
    })

    const parsed = uploadUser.safeParse(await withOnboardingFields(cached))
    expect(parsed.error?.issues.map((issue) => issue.path.join('.')) ?? []).toEqual([])
  })
})
