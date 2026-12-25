import { describe, expect, it } from 'vitest'
import { assertCiBucket, bucketsOfRun, isCiBucket, staleCiBuckets } from '../ci-buckets'

/**
 * What the CI bucket sweep may delete. It runs with keys that also reach real
 * users' buckets (the preview uses CI's), so everything here is a name it must
 * refuse unless it is certain. The `stashly-` names are real ones, from CI logs
 * and docs.
 */
const NOT_OURS = [
  'stashly-alongvili-j0o60njo',
  'stashly-devgvili-a1b2c3d4',
  'stashly-alonposhil-a1b2c3d4',
  'stashly-contributor-a1b2c3d4',
  'stashly-johndoe-a1b2c3d4',
  // Older test buckets: the owner decides on those from a list.
  'stashly-e2etestuser-1x6fcb4p',
  'stashly-visualtester-b0o9xv3b',
  // People whose name reads like the prefix.
  'stashly-ci-a1b2c3d4',
  'stashly-cir123a1-a1b2c3d4',
  'default-bucket',
  '',
  'stashlyci',
  'stashlyci-r51687646450a1',
  'stashlyci-r51687646450a1-',
  'stashlyci-e2etestuser-1x6fcb4p',
  'my-stashlyci-r1a1-e2etestuser-1x6fcb4p',
  'stashlyci-r1a1-e2etestuser-1x6fcb4p\nstashly-johndoe-a1b2c3d4',
]
const PROTECTED = ['stashlyci-r1a1-alongvili-1x6fcb4p', 'stashlyci-r1a1-alonposhil-1x6fcb4p', 'stashlyci-r1a1-contributor-1x6fcb4p']
const OURS = [
  'stashlyci-r51687646450a1-e2etestuser-1x6fcb4p',
  'stashlyci-r51687646450a12-visualempty-b0o9xv3b',
  // A name with no latin letters cleans to nothing.
  'stashlyci-r51687646450a1--b0o9xv3b',
]

describe('the CI bucket sweep', () => {
  it.each(NOT_OURS)('refuses %j', (name) => {
    expect(isCiBucket(name)).toBe(false)
    expect(() => assertCiBucket(name)).toThrow(/refused/)
  })

  it.each(PROTECTED)('refuses the protected name %s even with the CI prefix', (name) => {
    expect(isCiBucket(name)).toBe(false)
    expect(() => assertCiBucket(name)).toThrow(/refused/)
  })

  it.each(OURS)('accepts %s', (name) => {
    expect(isCiBucket(name)).toBe(true)
    expect(() => assertCiBucket(name)).not.toThrow()
  })

  it("takes one run's buckets, every attempt's, and not a longer run id's", () => {
    const mine = ['stashlyci-r51a1-x-aaaaaaaa', 'stashlyci-r51a10-x-aaaaaaaa']
    const others = ['stashlyci-r511a1-x-aaaaaaaa', 'stashlyci-r5a1-x-aaaaaaaa', 'stashlyci-r51a1-alongvili-aaaaaaaa', ...NOT_OURS]
    expect(bucketsOfRun([...mine, ...others].map((name) => ({ name })), '51').map((b) => b.name)).toEqual(mine)
  })

  it.each(['', 'stashly', '51a1', '.*'])('refuses to look for a run called %j', (runId) => {
    expect(() => bucketsOfRun([{ name: 'stashly-johndoe-a1b2c3d4' }], runId)).toThrow(/run id/)
  })

  it('finds stale CI buckets by age, and keeps one with no date', () => {
    const now = new Date('2026-12-25T12:00:00Z')
    const old = new Date('2026-12-25T05:59:00Z')
    const buckets = [
      { name: 'stashlyci-r1a1-old-aaaaaaaa', createdAt: old },
      { name: 'stashlyci-r2a1-young-aaaaaaaa', createdAt: new Date('2026-12-25T06:01:00Z') },
      { name: 'stashlyci-r3a1-undated-aaaaaaaa' },
      ...[...NOT_OURS, ...PROTECTED].map((name) => ({ name, createdAt: old })),
    ]
    expect(staleCiBuckets(buckets, now, 6 * 3_600_000).map((b) => b.name)).toEqual(['stashlyci-r1a1-old-aaaaaaaa'])
  })

  it('refuses an age a running job could reach', () => {
    expect(() => staleCiBuckets([], new Date(), 3_600_000)).toThrow(/2 hours/)
  })
})
