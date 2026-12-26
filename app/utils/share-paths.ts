/**
 * A share link's id is the key to what it opens: whoever holds the address
 * gets in. So it is followed only to pages of its own, and it never leaves the
 * app in an analytics event or an error report.
 */

const SHARE_PATH = /^\/s\/sl_[\w-]+(?:\/items\/[\w-]+)?$/

/**
 * `next` when it is a share page, else null. Anything else is refused, so the
 * sign-in page can't be used to send someone to another site.
 *
 * @example
 * safeNextPath('/s/sl_abc')        // → '/s/sl_abc'
 * safeNextPath('//evil.example')   // → null
 */
export function safeNextPath(next: string | null | undefined): string | null {
  // `$` also matches before a final line break, so that is refused on its own.
  return next && !/\s/.test(next) && SHARE_PATH.test(next) ? next : null
}

/** The sign-in page that comes back to this link afterwards. */
export const signInPathFor = (linkId: string) =>
  `/auth/sign-in?next=${encodeURIComponent(`/s/${linkId}`)}`

/** `sl_` and an id, but not in the middle of a word: `%2F` before it is fine. */
const SHARE_ID = /(?<![A-Za-z0-9_-])sl_[\w-]{8,}|(?<=%2F)sl_[\w-]{8,}/gi

/**
 * A copy of an event or error report with every share link id in it replaced,
 * at any depth.
 *
 * @example
 * withoutShareIds({ url: 'https://…/s/sl_kO3hZx81aa' }) // → { url: 'https://…/s/sl_…' }
 */
export function withoutShareIds<T>(value: T): T {
  if (typeof value === 'string') return value.replace(SHARE_ID, 'sl_…') as T
  if (Array.isArray(value)) return value.map(withoutShareIds) as T
  if (value === null || typeof value !== 'object') return value
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, withoutShareIds(entry)])
  ) as T
}
