import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

/**
 * Passwords on share links: how they are stored, checked and guessed at.
 *
 * `ShareLink.password` holds `scrypt$<salt>$<hash>`. Links made before
 * 2026-12-26 hold the password itself; those still open, and are hashed the
 * first time they do (`unlockShareLink`).
 */
const hashOf = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  length: number
) => Promise<Buffer>
const KEY_BYTES = 32

/** @example await hashSharePassword('open sesame') // → 'scrypt$9f…$c1…' */
export async function hashSharePassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await hashOf(password, salt, KEY_BYTES)
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`
}

export const isHashedSharePassword = (stored: string) =>
  stored.startsWith('scrypt$')

const sha256 = (text: string) => createHash('sha256').update(text).digest()

export async function isSharePassword(
  password: string,
  stored: string
): Promise<boolean> {
  if (!isHashedSharePassword(stored))
    return timingSafeEqual(sha256(password), sha256(stored))
  const [, salt, hash] = stored.split('$')
  const expected = Buffer.from(hash ?? '', 'hex')
  if (!salt || expected.length !== KEY_BYTES) return false
  return timingSafeEqual(
    await hashOf(password, Buffer.from(salt, 'hex'), KEY_BYTES),
    expected
  )
}

/**
 * What a visitor's cookie holds after the right password. Made from the stored
 * hash, so a new password shuts out everyone who used the old one.
 */
export const shareProof = (linkId: string, stored: string) =>
  sha256(`${linkId}:${stored}`).toString('base64url')

const WINDOW_MS = 15 * 60_000
/** Tries per address, then per link from every address together. */
const MAX_PER_ADDRESS = 5
const MAX_PER_LINK = 100
const MAX_TRACKED = 10_000
const attempts = new Map<string, { count: number; until: number }>()

function countAttempt(key: string, max: number, now: number): boolean {
  const seen = attempts.get(key)
  if (!seen || seen.until <= now) {
    attempts.set(key, { count: 1, until: now + WINDOW_MS })
    return true
  }
  if (seen.count >= max) return false
  seen.count++
  return true
}

/**
 * Counts one try at a link's password, before it is checked, and says whether
 * it may go ahead. Counting afterwards would let tries sent together all pass.
 *
 * Kept in this process: a restart forgets it, and a second machine counts on
 * its own.
 */
export function mayTrySharePassword(
  linkId: string,
  address: string,
  now = Date.now()
): boolean {
  if (attempts.size > MAX_TRACKED) {
    for (const [key, { until }] of attempts)
      if (until <= now) attempts.delete(key)
  }
  return (
    countAttempt(`${linkId}|${address}`, MAX_PER_ADDRESS, now) &&
    countAttempt(linkId, MAX_PER_LINK, now)
  )
}

/** The right password was given: this address starts over. */
export const forgetShareAttempts = (linkId: string, address: string) =>
  attempts.delete(`${linkId}|${address}`)
