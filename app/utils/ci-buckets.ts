/** What every bucket name starts with, unless CI's e2e job set its own prefix. */
const DEFAULT_PREFIX = 'stashly'

/** `stashlyci-r{run id}a{attempt}`: the e2e job that made the bucket. */
const CI_PREFIX = /^stashlyci-r\d+a\d+$/

/**
 * What a new bucket's name starts with. CI's e2e job sets `BUCKET_PREFIX` to
 * its run, so the buckets of a run that was cancelled can still be told from a
 * user's: a user's always starts with `stashly-`, which no CI prefix does.
 *
 * Read only where `CI` is set, which GitHub does and Fly doesn't. The sweep
 * deletes by this prefix, so a deployed app must not be able to use it.
 *
 * @throws When CI sets a prefix the sweep wouldn't find.
 */
export function bucketPrefix(env: { CI?: string; BUCKET_PREFIX?: string }): string {
  if (!env.CI || !env.BUCKET_PREFIX) return DEFAULT_PREFIX
  if (!CI_PREFIX.test(env.BUCKET_PREFIX)) {
    throw new Error(`BUCKET_PREFIX must look like stashlyci-r123a1, got "${env.BUCKET_PREFIX}"`)
  }
  return env.BUCKET_PREFIX
}

/** A bucket the e2e job made: its run and attempt, then the rest of the name. */
const CI_BUCKET = /^stashlyci-r\d+a\d+-[a-z0-9-]+$/

/** Parts of real accounts' bucket names (owner, 24 Dec 2026). Refused even with the CI prefix. */
const PROTECTED = ['gvili', 'poshil', 'contrib']

export type ListedBucket = { name: string; createdAt?: Date }

/** Whether CI's e2e job made this bucket. On any doubt the answer is no. */
export function isCiBucket(name: string): boolean {
  return CI_BUCKET.test(name) && !PROTECTED.some((part) => name.includes(part))
}

/**
 * The last check before a sweep deletes a bucket.
 *
 * @throws When CI's e2e job didn't make it.
 */
export function assertCiBucket(name: string) {
  if (!isCiBucket(name)) throw new Error(`refused: "${name}" is not a bucket CI's e2e job made`)
}

/**
 * The buckets a CI run's e2e job made, in every attempt: a re-run of only the
 * failed cleanup has a new attempt number and the old attempt's buckets.
 *
 * @example
 * bucketsOfRun(listed, '51687646450')
 */
export function bucketsOfRun(buckets: ListedBucket[], runId: string): ListedBucket[] {
  if (!/^\d+$/.test(runId)) throw new Error(`"${runId}" is not a CI run id`)
  return buckets.filter((bucket) => bucket.name.startsWith(`stashlyci-r${runId}a`) && isCiBucket(bucket.name))
}

/** The e2e job is stopped after 30 minutes, so nothing this old is still in use. */
const MIN_STALE_MS = 2 * 3_600_000

/**
 * CI's buckets older than `minAgeMs`, whatever run made them. One the listing
 * gives no date for is kept out: its age isn't known.
 *
 * @throws When the age is under 2 hours, which a running job's bucket could reach.
 */
export function staleCiBuckets(buckets: ListedBucket[], now: Date, minAgeMs: number): ListedBucket[] {
  if (!(minAgeMs >= MIN_STALE_MS)) throw new Error('a stale bucket must be at least 2 hours old')
  return buckets.filter(
    ({ name, createdAt }) => isCiBucket(name) && !!createdAt && now.getTime() - createdAt.getTime() >= minAgeMs
  )
}
