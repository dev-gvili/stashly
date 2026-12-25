/**
 * Deletes the Tigris buckets a run of CI's e2e job left behind, and fails when
 * any are still there. With `--stale`, looks for every run's that are over 6
 * hours old instead: what a lost runner left. That only lists them, and fails
 * when there are any, unless `--apply` is given too.
 *
 *   npx tsx scripts/sweep-ci-buckets.ts --stale [--apply]
 *   CI=true GITHUB_RUN_ID=123 BUCKET_PREFIX=stashlyci-r123a1 npx tsx scripts/sweep-ci-buckets.ts
 *
 * The teardown deletes a run's buckets, but a cancelled run never reaches it
 * (25 of 25 between 1 Nov and 24 Dec 2026), and the names are lost with the
 * job's database. The keys also reach real users' buckets, so what may be
 * deleted is decided by name in `app/utils/ci-buckets.ts` and checked again
 * before every delete. Only names with the CI prefix are printed: the logs are
 * public.
 */
import { appendFileSync } from 'node:fs'
import { ListBucketsCommand } from '@aws-sdk/client-s3'
import { createUserBucket, s3 } from '@/services/s3'
import { assertCiBucket, bucketsOfRun, staleCiBuckets, type ListedBucket } from '@/utils/ci-buckets'
import { bucketExists, deleteTestBucket } from '../tests/e2e/e2e-bucket'

const ROUNDS = 3
const LISTING_TRIES = 10
const LISTING_WAIT_MS = 2_000
const STALE_HOURS = 6

async function listBuckets(): Promise<ListedBucket[]> {
  const buckets: ListedBucket[] = []
  let ContinuationToken: string | undefined
  do {
    const page = await s3.send(new ListBucketsCommand({ ContinuationToken }))
    for (const { Name, CreationDate } of page.Buckets ?? []) if (Name) buckets.push({ name: Name, createdAt: CreationDate })
    ContinuationToken = page.ContinuationToken
  } while (ContinuationToken)
  return buckets
}

/** Deletes what `find` picks from the listing, and answers the names that are still there. */
async function sweep(find: (buckets: ListedBucket[]) => ListedBucket[]): Promise<{ found: string[]; left: string[] }> {
  const found = new Set<string>()
  // Again from a new listing: one that lagged behind can have missed a bucket.
  for (let round = 1; round <= ROUNDS; round++) {
    const names = find(await listBuckets()).map((bucket) => bucket.name)
    for (const name of names) found.add(name)
    if (names.length === 0) break
    await Promise.all(
      names.map((name) => {
        assertCiBucket(name)
        return deleteTestBucket(name)
      })
    )
  }
  // Asked one by one: a listing can still show a bucket that was just deleted.
  const left: string[] = []
  for (const name of new Set([...found, ...find(await listBuckets()).map((bucket) => bucket.name)]))
    if (await bucketExists(name)) left.push(name)
  return { found: [...found], left }
}

/** Prints the result and adds it to the run's summary. Answers whether nothing is left. */
function report(what: string, left: string[]) {
  console.log(`[ci-buckets] ${what}`)
  for (const name of left) console.log(`[ci-buckets] left behind: ${name}`)
  if (left.length > 0) console.log(`::error title=Test buckets left on Tigris::${left.length} bucket(s) left behind; the names are in the log.`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Test buckets:** ${what}\n`)
  return left.length === 0
}

async function sweepRun(runId: string) {
  const mine = (buckets: ListedBucket[]) => bucketsOfRun(buckets, runId)
  mine([])
  // A bucket of our own first: until the listing shows it, "none left" proves
  // nothing (a key that lists only some buckets, or a listing that lags).
  const now = new Date()
  const control = await createUserBucket({ id: 'sweep', name: 'sweepcontrol', email: '', emailVerified: true, createdAt: now, updatedAt: now })
  assertCiBucket(control)
  for (let attempt = 1; !mine(await listBuckets()).some((bucket) => bucket.name === control); attempt++) {
    if (attempt === LISTING_TRIES) {
      await deleteTestBucket(control)
      throw new Error(`the bucket listing never showed ${control}, so leftovers can't be counted`)
    }
    await new Promise((resolve) => setTimeout(resolve, LISTING_WAIT_MS))
  }

  const { found, left } = await sweep(mine)
  const leftovers = found.filter((name) => name !== control)
  for (const name of leftovers) console.log(`[ci-buckets] the tests left ${name}`)
  return report(`run ${runId}: the tests left ${leftovers.length}, ${left.length} still there after the sweep`, left)
}

async function sweepStale(apply: boolean) {
  const now = new Date()
  const stale = (buckets: ListedBucket[]) => staleCiBuckets(buckets, now, STALE_HOURS * 3_600_000)
  const listed = await listBuckets()
  // The account always holds users' buckets, so an empty listing is a key that can't see them.
  if (listed.length === 0) throw new Error("the bucket listing is empty, so leftovers can't be counted")
  const found = stale(listed)
  for (const { name, createdAt } of found) console.log(`[ci-buckets] ${name} made ${createdAt?.toISOString()}`)
  if (!apply) {
    return report(
      `dry run, nothing deleted: ${found.length} CI bucket(s) over ${STALE_HOURS} h old`,
      found.map((bucket) => bucket.name)
    )
  }
  const { left } = await sweep(stale)
  return report(`${found.length} CI bucket(s) over ${STALE_HOURS} h old, ${left.length} still there after the sweep`, left)
}

const sweeping = process.argv.includes('--stale')
  ? sweepStale(process.argv.includes('--apply'))
  : sweepRun(process.env.GITHUB_RUN_ID ?? '')

sweeping
  .then((clean) => process.exit(clean ? 0 : 1))
  .catch((error) => {
    console.error('[ci-buckets] the sweep failed', error)
    console.log("::error title=Test bucket sweep failed::Buckets may be left behind; see this step's log.")
    process.exit(1)
  })
