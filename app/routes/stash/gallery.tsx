import { sessionContext } from '@/.server/middleware/context'
import type { Route } from './+types/gallery'
import { Gallery } from '@/components/Gallery'
import { getGalleryDepthMaps } from '@/services/depth-map-actions'
import { getGalleryMedia, getGalleryTotals } from '@/services/thumbnail-actions'
import { parseGalleryParams } from '@/utils/filters/gallery.filters'
import { galleryTake, toGalleryImage } from '@/utils/gallery-images'
import type { ShouldRevalidateFunctionArgs } from 'react-router'
import { parseGalleryPrefs } from '@/utils/gallery-layout'
import { QUERY_KEY, SEARCH_MODE_KEY } from '@/utils/filter-data'
export function meta({ matches }: Route.MetaArgs) {
  return [
    { title: `Stashly - ${matches.at(-1)?.pathname}` },
    { description: 'Gallery' },
  ]
}

export async function loader({ request, url: pageUrl, params: routeParams, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)
  // The router's `url`, not `request.url`: arriving by a link inside the app,
  // that one is `/images.data`, and the page took itself for the old gallery.
  const url = new URL(pageUrl)
  const searchParams = url.searchParams
  const isGalleryPage = url.pathname.endsWith('/images')
  // The gallery (`/stash/images`: photos and videos, one page) runs the header
  // search on the client; left in, `query` would also narrow this list to name
  // matches and hide files found by content.
  if (isGalleryPage) {
    searchParams.delete(QUERY_KEY)
    searchParams.delete(SEARCH_MODE_KEY)
  }
  const { params, filters } = parseGalleryParams(searchParams)

  // Newest first, a page at a time (`?take=`, "Load More"). The unlinked
  // `/stash/videos` and workspace pages still list their newest 200 files that have a
  // thumbnail: their tiles can't make a missing one.
  const [media, totals] = isGalleryPage
    ? await Promise.all([
        getGalleryMedia(session.user.id, filters, galleryTake(params.take)),
        getGalleryTotals(session.user.id, filters),
      ])
    : [
        // `workspaceId` is present only on /:me/workspaces/:workspaceId/gallery;
        // the action checks membership and scopes the list to that workspace.
        await getGalleryMedia(
          session.user.id,
          { AND: [filters, { thumbnails: { some: { bucket: { not: null } } } }].flat() },
          200,
          routeParams.workspaceId
        ),
        null,
      ]
  const images = media.map(toGalleryImage)
  // Read here so the server render already uses the viewer's gap / size /
  // grouping, and nothing shifts on hydrate.
  const prefs = parseGalleryPrefs(request.headers.get('cookie'))
  // One crumb, the page itself: the header's `<Breadcrumbs />` renders it as
  // the current page, the same trail the file page shows.
  const crumbs = isGalleryPage
    ? [{ id: 'images', name: 'Gallery', parentId: null, type: 'folder' as const }]
    : undefined
  // The clock the date groups are built against: the server render and the
  // browser both use this one, so they build the same groups.
  // Images with a saved depth map sway in place (`useGalleryDepthMaps`). One
  // `depth/` listing per bucket, streamed: the tiles paint without waiting.
  const depthMaps = isGalleryPage
    ? getGalleryDepthMaps(
        session.user.id,
        images.map((image) => image.id)
      ).catch(() => ({}))
    : null
  return { data: images, totals, prefs, crumbs, now: Date.now(), depthMaps }
}

/**
 * Params the Images page handles on the client: layout, the header search
 * (`query`, `searchMode`) and the selection.
 */
const CLIENT_ONLY_PARAMS = new Set([
  'layout',
  QUERY_KEY,
  SEARCH_MODE_KEY,
  'selectedItems',
])

/**
 * Skip the loader (a page of rows plus thumbnail signing) when a navigation only
 * changed a client-side param. Submissions (trash, restore, pin) still
 * revalidate as usual.
 */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formMethod || currentUrl.pathname !== nextUrl.pathname) {
    return defaultShouldRevalidate
  }
  const keys = new Set([...currentUrl.searchParams.keys(), ...nextUrl.searchParams.keys()])
  for (const key of keys) {
    if (CLIENT_ONLY_PARAMS.has(key)) continue
    if (
      currentUrl.searchParams.getAll(key).join() !== nextUrl.searchParams.getAll(key).join()
    ) {
      return defaultShouldRevalidate
    }
  }
  return false
}

export default function Index({ loaderData }: Route.ComponentProps) {
  return (
    <Gallery
      images={loaderData.data}
      totals={loaderData.totals}
      prefs={loaderData.prefs}
      now={loaderData.now}
      depthMaps={loaderData.depthMaps}
    />
  )
}
