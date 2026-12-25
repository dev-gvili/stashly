import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateUniqueBucketName } from '@/services/s3'

/**
 * CI's database is thrown away with the job, so after a cancelled run only a
 * bucket's name can say it was a test's. Every real user's bucket starts with
 * `stashly-`, whatever they are called; CI's start with `stashlyci-r`.
 */
const user = (name: string) => ({ id: 'usr_1', name }) as Parameters<typeof generateUniqueBucketName>[0]

afterEach(() => vi.unstubAllEnvs())

describe('bucket names', () => {
  it("carry the CI run's prefix in CI", () => {
    vi.stubEnv('CI', 'true')
    vi.stubEnv('BUCKET_PREFIX', 'stashlyci-r51687646450a1')
    const name = generateUniqueBucketName(user('E2E Test User 1 with a long name'))
    expect(name).toMatch(/^stashlyci-r51687646450a1-e2etestuser1with-[a-z0-9]{8}$/)
    expect(name.length).toBeLessThanOrEqual(63)
  })

  it('start with stashly- when no prefix is set', () => {
    vi.stubEnv('BUCKET_PREFIX', undefined)
    expect(generateUniqueBucketName(user('John Doe'))).toMatch(/^stashly-johndoe-[a-z0-9]{8}$/)
  })

  it('ignore the prefix outside CI, so a deployed app can never name a real bucket like a test one', () => {
    vi.stubEnv('CI', undefined)
    vi.stubEnv('BUCKET_PREFIX', 'stashlyci-r51687646450a1')
    expect(generateUniqueBucketName(user('John Doe'))).toMatch(/^stashly-johndoe-[a-z0-9]{8}$/)
  })

  it('refuse a prefix the sweep would not recognise', () => {
    vi.stubEnv('CI', 'true')
    vi.stubEnv('BUCKET_PREFIX', 'stashly-ci')
    expect(() => generateUniqueBucketName(user('John Doe'))).toThrow(/BUCKET_PREFIX/)
  })
})
