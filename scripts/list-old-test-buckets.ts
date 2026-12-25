/**
 * Lists the test buckets the E2E tests left on Tigris before CI's buckets had
 * their own prefix (24 Dec 2026), so the owner can choose which to delete.
 * Reads only: there is no delete in this file.
 *
 *   npx tsx scripts/list-old-test-buckets.ts
 *
 * The logs are public, so a bucket that isn't certainly a test user's is
 * counted and never named.
 */
import { ListBucketsCommand, ListObjectsV2Command, type Bucket } from '@aws-sdk/client-s3'
import { s3 } from '@/services/s3'

/** The seeded users' names, cleaned as `createUserBucket` does, and its 8-character ending. */
const OLD_TEST_BUCKET = /^stashly-(e2etestuser[1-8]?|visualtester|visualempty|repaire2e[1-6])-[a-z0-9]{8}$/
const AT_ONCE = 20

async function main() {
  const all: Bucket[] = []
  let ContinuationToken: string | undefined
  do {
    const page = await s3.send(new ListBucketsCommand({ ContinuationToken }))
    all.push(...(page.Buckets ?? []))
    ContinuationToken = page.ContinuationToken
  } while (ContinuationToken)

  const old = all.filter((bucket) => OLD_TEST_BUCKET.test(bucket.Name ?? ''))
  const ci = all.filter((bucket) => bucket.Name?.startsWith('stashlyci-'))
  const rows: string[] = []
  for (let i = 0; i < old.length; i += AT_ONCE) {
    rows.push(
      ...(await Promise.all(
        old.slice(i, i + AT_ONCE).map(async ({ Name, CreationDate }) => {
          const { Contents = [], IsTruncated } = await s3.send(new ListObjectsV2Command({ Bucket: Name }))
          const bytes = Contents.reduce((sum, object) => sum + (object.Size ?? 0), 0)
          const last = Contents.map((object) => object.LastModified?.toISOString() ?? '').sort().at(-1)
          return [CreationDate?.toISOString() ?? '-', Name, `${Contents.length}${IsTruncated ? '+' : ''}`, bytes, last ?? '-'].join('\t')
        })
      ))
    )
  }
  console.log('[old-buckets] made\tname\tobjects\tbytes\tlast object')
  for (const row of rows.sort()) console.log(`[old-buckets] ${row}`)
  console.log(`[old-buckets] ${all.length} in all: ${old.length} old test buckets, ${ci.length} from CI, ${all.length - old.length - ci.length} others (not named, never touched)`)
}

main().catch((error) => {
  console.error('[old-buckets] the listing failed', error)
  process.exit(1)
})
