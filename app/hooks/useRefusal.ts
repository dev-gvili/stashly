import { useCallback, useEffect, useRef, useState } from 'react'
import type { Fetcher } from 'react-router'
import { refusalText, wentThrough } from '@/utils/refusal'

/**
 * Holds why the last action was refused, for `RefusalNote` to show beside the
 * control. A new answer replaces it: a yes clears it.
 *
 * @param replies - The `data` of each fetcher the control sends with. One that
 *   was already there on mount is an old answer and isn't shown.
 *
 * @example
 * const refusal = useRefusal(fetcher.data)
 * <Button ref={anchor} onClick={send} />
 * <RefusalNote anchor={anchor} {...refusal} />
 *
 * @example
 * // An answer that isn't a fetcher's
 * refusal.show(await download(ids))
 */
export function useRefusal(...replies: unknown[]) {
  const [message, setMessage] = useState<string | null>(null)
  const show = useCallback((reply: unknown) => setMessage(refusalText(reply)), [])
  const clear = useCallback(() => setMessage(null), [])

  useFreshReply(replies, show)

  return { message, show, clear }
}

/**
 * Hands over each new answer, for a component that draws the message elsewhere.
 * Where two came at once, the refused one.
 */
export function useFreshReply(replies: unknown[], onReply: (reply: unknown) => void) {
  const seen = useRef(replies)
  useEffect(() => {
    const fresh = replies.filter((reply, i) => reply !== seen.current[i])
    seen.current = replies
    if (fresh.length > 0) onReply(fresh.find(refusalText))
  }, replies)
}

/**
 * Runs `onDone` once an action went through, so a window closes on the server's
 * yes and not on the press. It doesn't wait for the page's reload.
 *
 * @example
 * useWentThrough(fetcher, () => onOpenChange(false))
 */
export function useWentThrough(fetcher: Pick<Fetcher, 'state' | 'data'>, onDone: () => void) {
  const sent = useRef(false)
  useEffect(() => {
    if (fetcher.state === 'submitting') {
      sent.current = true
    } else if (sent.current) {
      sent.current = false
      if (wentThrough(fetcher.data)) onDone()
    }
  }, [fetcher.state, fetcher.data])
}
