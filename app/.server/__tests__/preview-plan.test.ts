import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { prisma } from '@/services/db'
import { findDefaultStoragePlan } from '@/services/storagePlan-actions'

vi.mock('@/services/stripe', () => ({ stripe: {} }))

/**
 * `fly.preview.toml` runs this file after the migrations, because sign-up
 * throws on a database without a free plan. Runs in a transaction that is
 * rolled back. Needs a live database.
 */
const sql = readFileSync('prisma/seedData/preview-plan.sql', 'utf8')

describe('preview-plan.sql', () => {
  it('gives a database without a free plan exactly one, however often it runs', async () => {
    const rollback = new Error('rollback')
    await expect(
      prisma.$transaction(async (tx) => {
        // An empty database, as far as the free plan goes: its tag and its
        // limits are unique, so both move out of the way too.
        await tx.$executeRaw`
          UPDATE "StoragePlan"
          SET type = 'custom', tag = id, "workspaceLimit" = "workspaceLimit" + 100000
          WHERE type = 'free'`
        expect(await tx.storagePlan.count({ where: { type: 'free' } })).toBe(0)

        await tx.$executeRawUnsafe(sql)
        await tx.$executeRawUnsafe(sql)
        expect(await tx.storagePlan.count({ where: { type: 'free' } })).toBe(1)
        expect((await findDefaultStoragePlan(tx)).name).toBe('Free - 15 GB')
        throw rollback
      })
    ).rejects.toBe(rollback)
  })
})
