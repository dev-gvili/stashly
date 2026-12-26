import { redirect } from 'react-router'
import { getShareVisitor } from '@/services/share-visitor'
import { getSharedDownload } from '@/services/share-visit-actions'
import type { Route } from './+types/download'

/** Sends the browser to a short-lived address for the file, or back to the link's page. */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { linkId, itemId } = params
  const url = await getSharedDownload(
    linkId,
    itemId,
    await getShareVisitor(request, context, linkId)
  )
  return redirect(url ?? `/s/${linkId}`)
}
