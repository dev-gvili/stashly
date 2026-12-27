import { useEffect } from 'react'
import useConfirm from './useConfirm'
import { LOST_REPLY_MESSAGE } from '@/utils/lost-reply'

/**
 * Says why the server refused an action whose control has nowhere to show it: a
 * menu row, a bulk button, a key press. Someone who moves a folder they made to
 * Trash is refused when others have files in it, and nothing said so.
 *
 * `ConnectionNotice` speaks for a request that got no reply.
 *
 * @param reply - The fetcher's `data`.
 *
 * @example
 * const fetcher = useFetcher()
 * useRefusalNotice(fetcher.data, 'This can’t be moved to Trash')
 */
export function useRefusalNotice(reply: unknown, title: string) {
  const { open } = useConfirm()
  useEffect(() => {
    const { success, error } = (reply ?? {}) as { success?: boolean; error?: string }
    if (success !== false || !error || error === LOST_REPLY_MESSAGE) return
    open({ title, description: error, confirmText: 'OK', cancelProps: { className: 'hidden' } })
  }, [reply])
}
