import { sessionContext } from '@/.server/middleware/context'
import { GridLayout } from '@/components/views/grid-view'
import { FileCardDetail } from '@/components/core-components/file-card-variants'
import { ItemCard } from '@/components/stash/item-card'
import { FolderCardTab } from '@/components/views/folder-card-components/folder-card-tab'
import { getItemsSharedWithUser } from '@/services/share-actions'
import type { Route } from './+types/shares'
import { redirect } from 'react-router'
import { usePagination } from '@/hooks/usePagination'
import { itemVariants } from '@/components/views/variants'
import { motion } from 'framer-motion'
import { Fragment } from 'react/jsx-runtime'
import { SelectionProvider } from '../../components/stash/selection'
import { LoadMoreItems } from '../../components/core-components/buttons'
import { useId } from 'react'
import { EmptySharesVector } from '@/components/states/vectors/empty-vectors'
import { GenericEmptyState } from '@/components/states/generic-empty-state'

// ---------------------------------------------------------------------------
// Loader — fetch items accessible to the current user via share permissions
// ---------------------------------------------------------------------------

export async function loader({ request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)
  const cursor = new URL(request.url).searchParams.get('cursor') ?? undefined
  return getItemsSharedWithUser(session.user.id, { cursor, limit: 50 })
}

/** A shared item's menu: what they may do with it, and a way out of it. */
const SharedItemMenu = () => (
  <>
    <ItemCard.Actions.Default />
    <ItemCard.Actions.Leave />
  </>
)

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default ({ loaderData }: Route.ComponentProps) => {
  const id = useId()
  const { items, loadMore, isLoading, hasMore } = usePagination<
    Route.ComponentProps['loaderData']['items'][number]
  >(50, '')

  if (items.length === 0 && !isLoading) {
    return (
      <>
        <h1 className="sr-only">Shares</h1>
        <GenericEmptyState
          icon={<EmptySharesVector />}
          title="Nothing shared with you yet"
          description="Items shared with you via links or direct invitations will appear here."
        />
      </>
    )
  }

  return (
    <Fragment key={id}>
      <h1 className="sr-only">Shares</h1>
      <SelectionProvider items={items?.map((i) => i.id)}>
        <GridLayout always>
          {items.map((item) => (
            <motion.div
              key={item.id}
              variants={itemVariants}
              transition={{ duration: 0.2 }}
            >
              {item.type === 'folder' ? (
                <FolderCardTab {...item}>
                  <SharedItemMenu />
                </FolderCardTab>
              ) : (
                <FileCardDetail item={item} actions={<SharedItemMenu />} />
              )}
            </motion.div>
          ))}
        </GridLayout>
      </SelectionProvider>
      <div className="col-span-full flex justify-center items-center h-full py-4">
        <LoadMoreItems
          loadMore={loadMore}
          isLoading={isLoading}
          hasMore={hasMore}
        />
      </div>
    </Fragment>
  )
}
