import { sessionContext } from '@/.server/middleware/context'
import { LoadMoreItems } from '@/components/core-components/buttons'
import { isSearchIndexSubmission } from '@/utils/revalidation'
import { FolderCardTab } from '@/components/views/folder-card-components/folder-card-tab'
import { GridLayout } from '@/components/views/grid-view'
import { ListLayout } from '@/components/views/list-view'
import { itemVariants } from '@/components/views/variants'
import { usePagination } from '@/hooks/usePagination'
import { getFavoritedItems } from '@/services/item-actions'
import { withRoles } from '@/services/permission-actions'
import { getQueryParam } from '@/utils/query-params'
import { motion } from 'framer-motion'
import { redirect, type ShouldRevalidateFunction } from 'react-router'
import type { Route } from './+types/favorites'
import { SelectionProvider } from '../../components/stash/selection'
import { FileCardDetail } from '@/components/core-components/file-card-variants';
import { GenericEmptyState } from '@/components/states/generic-empty-state'
import { EmptyFavoritesVector } from '@/components/states/vectors/empty-vectors'



export const shouldRevalidate: ShouldRevalidateFunction = ({
  formData,
  formAction,
  defaultShouldRevalidate,
}) => {
  // Background search-index writes (OCR pages, chunk embeddings) change no
  // rendered data. Without this, a 15-page OCR run re-ran this loader ~30
  // times for nothing.
  if (isSearchIndexSubmission(formData)) return false

  if (
    formAction &&
    ['sidebar', 'theme'].some((action) => formAction.includes(action))
  ) {
    return false
  }
  
  if (
    formData?.get('intent') === 'move_item' ||
    formData?.get('intent') === 'favorite' ||
    formData?.get('intent') === 'unfavorite' ||
    formData?.get('intent') === 'trash_item' ||
    formData?.get('intent') === 'rename_item'
  ) {
    return true
  }

  return defaultShouldRevalidate
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)

  const url = new URL(request.url)
  const cursor = getQueryParam(url.searchParams, 'cursor') ?? undefined

  const page = await getFavoritedItems({ userId: session.user.id, cursor })
  return { ...page, items: await withRoles(session.user, page.items) }
}

export default function Favorites() {
  const { items, loadMore, isLoading, hasMore } = usePagination<
    Route.ComponentProps['loaderData']['items'][number]
  >(50)

  return (
    <div className="w-full relative space-y-4">
      {/* The empty state says it all; its page still needs a name to be read out. */}
      <h1
        className={
          items.length > 0 ? 'font-stashly text-3xl font-semibold tracking-tighter' : 'sr-only'
        }
      >
        Favorites
      </h1>
      <SelectionProvider items={items.map((i) => i.id)}>
        {/* No empty grid: it appears after hydration (`?layout=` is written
            then) and would move the empty state. */}
        {items.length > 0 && <ListLayout items={items} />}
        {items.length > 0 && (
          <GridLayout>
            {items.map((item) => (
              <motion.div
                key={item.id}
                variants={itemVariants}
                transition={{ duration: 0.2 }}
              >
                {item.type === 'folder' ? (
                  <FolderCardTab {...item} />
                ) : (
                  <FileCardDetail item={item} />
                )}
              </motion.div>
            ))}
          </GridLayout>
        )}
      </SelectionProvider>
      {items.length === 0 && (
        <GenericEmptyState
          icon={<EmptyFavoritesVector />}
          title="No favorites yet"
          description="Favorite files or collections to keep them one click away"
          // Centred on the visible content area, like the collections empty state.
          className="absolute inset-x-0 top-0 h-[calc(100dvh-3.5rem)] [&_[data-slot=empty-title]]:uppercase"
        />
      )}
      {/* Left out when empty: with no grid its margin collapses through the
          wrapper and pushes the empty state down. */}
      {(items.length > 0 || hasMore) && (
        <div className="col-span-full flex justify-center mt-2">
          <LoadMoreItems loadMore={loadMore} isLoading={isLoading} hasMore={hasMore} />
        </div>
      )}
    </div>
  )
}
