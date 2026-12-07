/**
 * Echo's saved narration for one item (`narration/{itemId}.ogg` + `.json`).
 *
 * GET ?intent=presign — short-lived PUTs for the audio and its sidecar. Needs
 *                       write access; a viewer's narration stays in their tab.
 * GET ?intent=stored  — signed GETs for a saved narration, or null. Needs read
 *                       access.
 */
import { narrationApiRouteQuery } from '@/schemas/api.schemas'
import { getStoredNarration, presignNarrationUpload } from '@/services/narration-actions'
import { authMiddleware } from '@/services/middleware/auth'
import { sessionContext } from '@/services/middleware/context'
import { parseOrRespond, toErrorInfo } from '@/utils/api.errors'
import { parseSearchParams } from '@/utils/parsers'
import { data } from 'react-router'
import type { Route } from './+types/narration'

export const middleware: Route.MiddlewareFunction[] = [authMiddleware]

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)
  const { intent } = parseOrRespond(() => parseSearchParams({ request, schema: narrationApiRouteQuery }))
  try {
    if (intent === 'presign') return data(await presignNarrationUpload(session.user.id, params.itemId))
    return data({ narration: await getStoredNarration(session.user.id, params.itemId) })
  } catch (e) {
    const err = toErrorInfo(e)
    return data({ error: err.message }, { status: err.status ?? 500 })
  }
}
