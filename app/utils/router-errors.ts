import { isRouteErrorResponse } from 'react-router'
import { isLostReply } from '@/utils/lost-reply'

/**
 * True for an error the router caught that nothing else records: a bug in our
 * page code. An answer (404, 500) and a crash on the server, which reaches the
 * browser as "Unexpected Server Error", are recorded by the server, and a lost
 * reply by `lostReplyMiddleware`.
 */
export function isUnreportedError(error: unknown): boolean {
  if (isRouteErrorResponse(error) || isLostReply(error)) return false
  return !(
    error instanceof Error && error.message === 'Unexpected Server Error'
  )
}
