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
