import { LOST_REPLY_MESSAGE } from '@/utils/lost-reply'

/**
 * Why the server refused an action, from a fetcher's `data`; null when it
 * didn't. Our routes refuse with `{ success: false, error }` or `{ error }`.
 *
 * A request that got no reply is null too: `ConnectionNotice` speaks for it.
 *
 * @example
 * refusalText({ success: false, error: 'You do not have access to this item' }) // → 'You do not…'
 * refusalText({ pinned: true }) // → null
 * refusalText(undefined) // → null, as for an action that redirects
 */
export function refusalText(reply: unknown): string | null {
  const error = reply && typeof reply === 'object' && 'error' in reply ? reply.error : null
  return typeof error === 'string' && error && error !== LOST_REPLY_MESSAGE ? error : null
}

/**
 * True when an action went through. A lost reply is neither a refusal nor a
 * yes: a window stays open for it, with what was typed.
 */
export function wentThrough(reply: unknown): boolean {
  return !(reply && typeof reply === 'object' && 'error' in reply && reply.error)
}
