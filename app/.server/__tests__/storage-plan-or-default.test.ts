import { afterEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/services/db'
import { findStoragePlanOrDefault } from '@/services/storagePlan-actions'

// The layout loader's plan: a user whose onboarding stopped before its last
// step has no storagePlanId, and that used to throw on every page. Mocked, so
// it needs no database.
const ownPlan = { id: 'sp_own', type: 'pro' }
const freePlan = { id: 'sp_free', type: 'free' }

describe('findStoragePlanOrDefault', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the plan the id names', async () => {
    const findUnique = vi.spyOn(prisma.storagePlan, 'findUnique').mockResolvedValue(ownPlan as never)
    const findDefault = vi.spyOn(prisma.storagePlan, 'findFirstOrThrow')
    await expect(findStoragePlanOrDefault('sp_own')).resolves.toBe(ownPlan)
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'sp_own' } })
    expect(findDefault).not.toHaveBeenCalled()
  })

  it.each([null, undefined, ''])('falls back to the free plan when the id is %j', async (id) => {
    const findUnique = vi.spyOn(prisma.storagePlan, 'findUnique')
    vi.spyOn(prisma.storagePlan, 'findFirstOrThrow').mockResolvedValue(freePlan as never)
    await expect(findStoragePlanOrDefault(id)).resolves.toBe(freePlan)
    // A missing id never reaches Prisma, which rejects `where: { id: null }`.
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('falls back to the free plan when the id names no plan', async () => {
    vi.spyOn(prisma.storagePlan, 'findUnique').mockResolvedValue(null)
    const findDefault = vi
      .spyOn(prisma.storagePlan, 'findFirstOrThrow')
      .mockResolvedValue(freePlan as never)
    await expect(findStoragePlanOrDefault('sp_deleted')).resolves.toBe(freePlan)
    expect(findDefault).toHaveBeenCalledWith({ where: { type: 'free' } })
  })

  it('still throws when no free plan exists (an unseeded database)', async () => {
    vi.spyOn(prisma.storagePlan, 'findFirstOrThrow').mockRejectedValue(new Error('No StoragePlan found'))
    await expect(findStoragePlanOrDefault(null)).rejects.toThrow('No StoragePlan found')
  })
})
