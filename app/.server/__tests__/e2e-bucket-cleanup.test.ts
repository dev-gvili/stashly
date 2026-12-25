import { afterAll, describe, expect, it } from 'vitest'
import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import { e2eIds, OTHER_USER_EMAIL } from '../../../tests/e2e/constants'
import { deleteE2eUsers, e2eBuckets } from '../../../tests/e2e/global-teardown'
import { VISUAL_EMAILS } from '../../../tests/e2e/helpers/visual-seed'

/**
 * The E2E teardown deleted the two visual users' rows and never their buckets,
 * which onboarding had made when their pages opened: two buckets left behind by
 * every full run, about 237 between 1 and 24 Dec 2026. A row is the only thing
 * that names a bucket, so a row goes only after its bucket.
 *
 * Real rows in the real database, in a transaction that is always rolled back:
 * these are the seeded users' own emails, which an E2E run on this database
 * may be using.
 */
const EMAILS = [e2eIds(0).TEST_USER_EMAIL, e2eIds(1).TEST_USER_EMAIL, OTHER_USER_EMAIL, ...VISUAL_EMAILS]
const bucketOf = (email: string) => `stashly-cleanuptest-${EMAILS.indexOf(email)}`

class Rollback extends Error {}

/** Runs `check` with every seeded user naming a bucket of its own. */
async function withSeededUsers(check: (tx: Prisma.TransactionClient) => Promise<void>) {
  await prisma
    .$transaction(async (tx) => {
      for (const email of EMAILS)
        await tx.user.upsert({
          where: { email },
          create: { id: `usr_cleanup_${EMAILS.indexOf(email)}`, name: 'Cleanup', email, emailVerified: true, bucket: bucketOf(email) },
          update: { bucket: bucketOf(email) },
        })
      await check(tx)
      throw new Rollback()
    })
    .catch((error) => {
      if (!(error instanceof Rollback)) throw error
    })
}

afterAll(() => prisma.$disconnect())

describe('E2E teardown', () => {
  it('looks at the bucket of every user it deletes', async () => {
    await withSeededUsers(async (tx) => {
      const buckets = await e2eBuckets(tx)
      await deleteE2eUsers(tx, [])
      const left = await tx.user.count({ where: { email: { in: EMAILS } } })
      expect(left).toBe(0)
      expect(buckets.sort()).toEqual(EMAILS.map(bucketOf).sort())
    })
  })

  it('leaves out the placeholder, which is no bucket', async () => {
    await withSeededUsers(async (tx) => {
      await tx.user.update({ where: { email: OTHER_USER_EMAIL }, data: { bucket: 'default-bucket' } })
      expect(await e2eBuckets(tx)).not.toContain('default-bucket')
    })
  })

  it('keeps the row of a user whose bucket could not be deleted', async () => {
    await withSeededUsers(async (tx) => {
      const stuck = bucketOf(VISUAL_EMAILS[0])
      await deleteE2eUsers(tx, [stuck])
      const left = await tx.user.findMany({ where: { email: { in: EMAILS } }, select: { bucket: true } })
      expect(left).toEqual([{ bucket: stuck }])
    })
  })
})
