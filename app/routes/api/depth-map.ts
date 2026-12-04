/**
 * The Parallax feature's saved depth map for one item (`depth/{itemId}.png`).
 *
 * GET ?intent=presign — short-lived PUT for the PNG. Needs write access on the
 *                       item; a viewer's map stays in their tab.
 *
 * Reading a saved map needs no route: the item page's loader streams it
 * (`getStoredDepthMap`).
 */
import { depthMapApiRouteQuery } from '@/schemas/api.schemas'
import { presignDepthMapUpload } from '@/services/depth-map-actions'
import { authMiddleware } from '@/services/middleware/auth'
import { sessionContext } from '@/services/middleware/context'
import { parseOrRespond, toErrorInfo } from '@/utils/api.errors'
import { parseSearchParams } from '@/utils/parsers'
import { data } from 'react-router'
import type { Route } from './+types/depth-map'

export const middleware: Route.MiddlewareFunction[] = [authMiddleware]

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)
  parseOrRespond(() => parseSearchParams({ request, schema: depthMapApiRouteQuery }))

  try {
    return data(await presignDepthMapUpload(session.user.id, params.itemId))
  } catch (e) {
    const err = toErrorInfo(e)
    return data({ error: err.message }, { status: err.status ?? 500 })
  }
}
