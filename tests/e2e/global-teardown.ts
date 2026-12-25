import '@dotenvx/dotenvx/config'
import { PrismaClient } from '../../app/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { OTHER_USER_EMAIL, e2eIds } from './constants'
import { deleteTestBucket, PLACEHOLDER_BUCKET } from './e2e-bucket'
import { VISUAL_EMAILS } from './helpers/visual-seed'

/** Every worker's user, up to the 9 `e2eIds` can name: a leftover from a run with more workers goes too. */
const WORKER_EMAILS = Array.from({ length: 9 }, (_, i) => e2eIds(i).TEST_USER_EMAIL)

/** Every user the setup seeds. Rows and buckets are both deleted by this one list. */
const E2E_EMAILS = [...WORKER_EMAILS, OTHER_USER_EMAIL, ...VISUAL_EMAILS]

type Db = Pick<PrismaClient, 'user' | 'collectionMember'>

/**
 * The buckets the seeded users' rows name: the workers', made by the setup, and
 * the visual users', which the server's onboarding makes when one of their pages
 * opens (`withOnboardingFields`), because they are seeded without a bucket.
 */
export async function e2eBuckets(db: Db): Promise<string[]> {
  const users = await db.user.findMany({
    where: { email: { in: E2E_EMAILS } },
    select: { bucket: true },
  })
  return users.map((user) => user.bucket).filter((bucket) => bucket !== PLACEHOLDER_BUCKET)
}

/**
 * Deletes the seeded users, except one whose bucket is in `keptBuckets`: the row
 * is the only thing that names the bucket, and the next run deletes both.
 */
export async function deleteE2eUsers(db: Db, keptBuckets: string[]) {
  // Empty the users' collections in a statement of their own first. Left to
  // the user cascade, deleting a collection and its members in one statement
  // makes the collection-sync trigger update a row that same statement is
  // deleting, and Postgres aborts it (27000; see `wipe-test-users.ts`). The
  // gallery spec's "Add to collection" leaves a member behind.
  await db.collectionMember.deleteMany({
    where: { collection: { owner: { email: { in: E2E_EMAILS } } } },
  })
  await db.user.deleteMany({
    where: { email: { in: E2E_EMAILS }, bucket: { notIn: keptBuckets } },
  })
}

export default async function globalTeardown() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! })
  const prisma = new PrismaClient({ adapter })

  try {
    // Buckets first, while the rows still name them.
    const buckets = await e2eBuckets(prisma)
    const deleted = await Promise.all(buckets.map((bucket) => deleteTestBucket(bucket)))
    await deleteE2eUsers(prisma, buckets.filter((_, i) => !deleted[i]))
  } finally {
    await prisma.$disconnect()
  }
}
