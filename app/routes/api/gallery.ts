import { data } from 'react-router'
import type { Route } from './+types/gallery'
import { galleryImagesQuery } from '@/schemas/api.schemas'
import { authMiddleware } from '@/services/middleware/auth'
import { sessionContext } from '@/services/middleware/context'
import { getGalleryMedia } from '@/services/thumbnail-actions'
import { parseOrRespond } from '@/utils/api.errors'
import { parseGalleryParams } from '@/utils/filters/gallery.filters'
import { toGalleryImage } from '@/utils/gallery-images'
import { parseSearchParams } from '@/utils/parsers'

export const middleware: Route.MiddlewareFunction[] = [authMiddleware]

/**
 * `GET /api/gallery?ids=a,b`: those photos and videos as the gallery's tiles, under
 * the page's own filters and scope. Its search asks for the matches that
 * aren't among the ones loaded so far.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)
  const { searchParams } = new URL(request.url)
  const { ids } = parseOrRespond(() => parseSearchParams({ request, schema: galleryImagesQuery }))
  searchParams.delete('ids')
  const { filters } = parseGalleryParams(searchParams)
  const media = await getGalleryMedia(
    session.user.id,
    { AND: [filters, { id: { in: ids } }].flat() },
    ids.length
  )
  return data({ images: media.map(toGalleryImage) })
}
