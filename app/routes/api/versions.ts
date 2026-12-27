import { authMiddleware } from '@/services/middleware/auth'
import { sessionContext } from '@/services/middleware/context'
import { data } from 'react-router'
import type { Route } from './+types/versions'
import { parseFormData, parseSearchParams } from '@/utils/parsers'
import {
  versionsLoaderInput,
  versionsApiRouteInput,
  versionOutput,
  restoreVersionOutput,
} from '@/schemas/api.schemas'
import { parseOrRespond, rethrowAsResponse, toErrorInfo } from '@/utils/api.errors'
import {
  listVersions,
  getVersion,
  createVersion,
  restoreVersion,
  deleteVersion,
} from '@/services/version-actions'

export const middleware: Route.MiddlewareFunction[] = [authMiddleware]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)

  const { itemId: queryItemId, versionId: queryVersionId } = parseOrRespond(() =>
    parseSearchParams({
      request,
      schema: versionsLoaderInput,
    })
  )

  const itemId = params.itemId ?? queryItemId
  const versionId = params.versionId ?? queryVersionId

  if (versionId) {
    try {
      const version = await getVersion(session.user.id, versionId)
      return data({ version: versionOutput.parse(version) })
    } catch (e) {
      const err = toErrorInfo(e)
      return data(
        { error: err.message ?? 'Version not found' },
        { status: err.status ?? 404 }
      )
    }
  }

  if (!itemId) {
    return data({ error: 'itemId is required' }, { status: 400 })
  }

  try {
    const versions = await listVersions(session.user.id, itemId)
    return data({ versions: versions.map((v) => versionOutput.parse(v)) })
  } catch (e) {
    const err = toErrorInfo(e)
    return data(
      { error: err.message ?? 'Failed to list versions' },
      { status: err.status ?? 500 }
    )
  }
}

export async function action({ request, params, unstable_url, context, unstable_pattern }: Route.ActionArgs) {
  const session = context.get(sessionContext)

  const itemId = params.itemId
  if (!itemId) {
    return data({ error: 'itemId is required' }, { status: 400 })
  }

  try {
    const formData = await parseFormData({
      request,
      schema: versionsApiRouteInput,
    }).catch(rethrowAsResponse)

    if (formData.intent === 'create_version') {
      const version = await createVersion({
        itemId,
        userId: session.user.id,
        label: formData.label ?? null,
        version: formData.version ?? null,
        size: formData.size ?? null,
      })
      return data({ version: versionOutput.parse(version) }, { status: 201 })
    }

    if (formData.intent === 'restore_version') {
      const result = await restoreVersion({
        versionId: formData.versionId,
        itemId,
        userId: session.user.id,
      })
      return data({ success: true, result: restoreVersionOutput.parse(result) })
    }

    if (formData.intent === 'delete_version') {
      await deleteVersion({
        versionId: formData.versionId,
        ownerId: session.user.id,
      })
      return data({ success: true })
    }

    return data({ error: 'Invalid intent' }, { status: 400 })
  } catch (e) {
    const err = toErrorInfo(e)
    return data(
      { error: err.message ?? 'An error occurred' },
      { status: err.status ?? 500 }
    )
  }
}
