import { LoadMoreItems } from '@/components/core-components/buttons'
import { isSearchIndexSubmission } from '@/utils/revalidation'
import { FileCardDetail } from '@/components/core-components/file-card-variants'
import { FolderCardTab } from '@/components/views/folder-card-components/folder-card-tab'
import { GridLayout } from '@/components/views/grid-view'
import { ListLayout } from '@/components/views/list-view'
import { FilesEmptyState } from '@/components/states/files-empty-state'
import { usePagination } from '@/hooks/usePagination'
import { useCreatedItems } from '@/hooks/useUpload'
import { sessionContext } from '@/.server/middleware/context'
import { breadcrumbs } from '@/services/breadcrumbs'
import {
  getFolder,
  getFolderContent,
  retrieveFolderStats,
} from '@/services/item-actions'
import { withRoles } from '@/services/permission-actions'
import { formatSize } from '@/utils/formaters'
import { StashPageToolbar } from '@/components/views/stash-page-toolbar'
import type { LibraryStats } from '@/types/stash.types'
import {
  buildItemFilters,
  itemFilterSchema,
} from '@/utils/filters/item.filters'
import { parseSearchParams } from '@/utils/parsers'
import { parseOrRespond } from '@/utils/api.errors'
import { getQueryParamArray } from '@/utils/query-params'
import { type ShouldRevalidateFunction } from 'react-router'
import { SelectionProvider } from '../../components/stash/selection'
import type { Route } from './+types/folder'
import { toSearchSchema } from '@/utils'
import type { Prisma } from '@/prisma/client'
export async function loader({ request, params, context }: Route.LoaderArgs) {
  // Set by the layout middleware, which redirects anonymous requests before any
  // loader runs — so there is nothing to re-check here.
  const session = context.get(sessionContext)
  // This route serves two URL trees: /:me/stash/folders/:folderId and
  // /:me/workspaces/:workspaceId/folders/:folderId. `workspaceId` is present
  // only on the second, and is what decides the scope of everything below.
  // The access check itself lives in getFolderContent — loaders forward scope,
  // actions decide authority.
  const workspaceId = params.workspaceId

  let url = new URL(request.url)
  let searchParams = url.searchParams
  searchParams.set('currentUserId', session.user.id)
  searchParams.set('parentId', params.folderId)

  let parsedParams = parseOrRespond(() => parseSearchParams({
    schema: toSearchSchema<
      typeof itemFilterSchema,
      Prisma.ItemOrderByWithRelationInput,
      Prisma.ItemInclude
    >({ schema: itemFilterSchema }),
    searchParams,
  }), 'text')

  let filters = buildItemFilters(parsedParams)

  const [folder, folderContent, crumbs, stats] = await Promise.all([
    getFolder(params.folderId, session.user.id, workspaceId),
    getFolderContent({
      userId: session.user.id,
      workspaceId,
      cursor: parsedParams.cursor,
      limit: 50,
      where: {
        ...filters,
        parentId: params.folderId,
        ...(workspaceId ? { workspaceId } : {}),
      },
      orderBy: parsedParams.orderBy,
      foldersFirst: true,
    }),
    breadcrumbs(params.folderId, session.user.id),
    retrieveFolderStats(params.folderId),
  ])

  // The owner-vs-recipient trim now lives inside breadcrumbs(), so all three
  // callers get it rather than only this one.

  // For someone else's folder only: what the viewer may do, here and with each
  // item. Their own folders cost no query.
  const [here, ...items] = await withRoles(session.user, [
    { id: folder.id, driveId: folder.driveId, workspaceId: folder.workspaceId },
    ...folderContent.items,
  ])

  return {
    ...folderContent,
    items: items as typeof folderContent.items,
    role: here.role,
    crumbs,
    me: params.me,
    folderName: folder?.name ?? null,
    driveId: folder?.driveId ?? '',
    // Formatted server-side so the BigInt byte counts stay out of the payload.
    // Counts are folder-scoped; the storage meter stays drive-wide.
    stats: {
      ...stats,
      // Raw too, so an upload's rows can be added to it in the browser.
      sizeBytes: Number(stats.sizeBytes),
      size: formatSize('byte', 'unit', Number(stats.sizeBytes)),
    },
  }
}

export const shouldRevalidate: ShouldRevalidateFunction = ({
  nextUrl,
  currentUrl,
  formAction,
  formData,
  defaultShouldRevalidate,
}) => {
  // Background search-index writes (OCR pages, chunk embeddings) change no
  // rendered data. Without this, a 15-page OCR run re-ran this loader ~30
  // times for nothing.
  if (isSearchIndexSubmission(formData)) return false

  let currentSelectedItems = getQueryParamArray(
    currentUrl.searchParams,
    'selectedItems'
  )
  let nextSelectedItems = getQueryParamArray(
    nextUrl.searchParams,
    'selectedItems'
  )

  if (['sidebar', 'theme'].some((action) => formAction?.includes(action))) {
    return false
  }

  if (
    formData?.get('intent') === 'move_items' ||
    formData?.get('intent') === 'trash_items' ||
    formData?.get('intent') === 'create_folder'
  ) {
    return true
  }

  if (
    currentSelectedItems.length !== nextSelectedItems.length &&
    currentUrl.pathname === nextUrl.pathname
  ) {
    return false
  }

  return defaultShouldRevalidate
}

export default ({ loaderData, params }: Route.ComponentProps) => {
  let { items, insertItems, loadMore, isLoading, hasMore } = usePagination<
    Route.ComponentProps['loaderData']['items'][number]
  >(50, '')
  // An upload's new rows go straight into the list and the counts, rather
  // than reloading the folder after every few files (tech-debt item 45).
  const live = useCreatedItems({
    statsFolderId: params.folderId,
    stats: loaderData.stats,
    insert: (rows: typeof items) =>
      insertItems(rows, { foldersFirst: true, parentId: params.folderId }),
  })
  const stats = { ...live, size: formatSize('byte', 'unit', live.sizeBytes) }
  return (
    <div className="w-full h-full relative space-y-4">
      {/* SelectionProvider must wrap the toolbar too — it reads the shared
          selection actor and only enters bulk mode once this route's ids are
          registered. */}
      <SelectionProvider items={items.map((i) => i.id)}>
        <StashPageToolbar
          stats={stats}
          items={items}
          parentId={params.folderId}
          parentName={loaderData.folderName}
          driveId={loaderData.driveId}
        />
        {/* Only a folder that really holds nothing says so: when a filter
            hides every item, the counts are non-zero and the grid stays. */}
        {items.length === 0 && !isLoading && stats.files + stats.folders === 0 ? (
          <FilesEmptyState
            variant="folder"
            folderId={params.folderId}
            readOnly={loaderData.role === 'read'}
            className="h-auto py-16"
          />
        ) : (
          <>
            <ListLayout items={items} />
            <GridLayout>
              {items.map((item) =>
                item.type === 'folder' ? (
                  <FolderCardTab key={item.id} {...item} />
                ) : (
                  <FileCardDetail key={item.id} item={item} showActions />
                )
              )}
            </GridLayout>
          </>
        )}
      </SelectionProvider>
      <div className="col-span-full flex justify-center mt-2">
        <LoadMoreItems
          loadMore={loadMore}
          isLoading={isLoading}
          hasMore={hasMore}
        />
      </div>
    </div>
  )
}
