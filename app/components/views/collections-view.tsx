import { useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  CollectionCard,
  CollectionListHeader,
  type CollectionCardItem,
} from '@/components/core-components/collection-card'
import { NewCollectionDialog } from '@/components/core-components/collection-dialogs'
import type { CollectionLayout } from '@/components/collections'
import { AddFillIcon } from '@/components/icons'
import { GenericEmptyState } from '@/components/states/generic-empty-state'
import { NoCollectionsVector } from '@/components/states/vectors/empty-vectors'
import { Badge } from '@/ui/badge'
import { Button } from '@/ui/button'
import { cn } from '@/utils/styles'

interface CollectionsViewProps {
  collections: CollectionCardItem[]
}

/**
 * Collections index: header with the one "New collection" CTA, and the
 * collections as cards or rows (`?layout=`, switched from the app header's
 * layout toggle). With no collections the empty state owns the CTA.
 *
 * @example
 * <CollectionsView collections={loaderData.collections} />
 */
export function CollectionsView({ collections }: CollectionsViewProps) {
  const [searchParams] = useSearchParams()
  const [newOpen, setNewOpen] = useState(false)

  const view: CollectionLayout = searchParams.get('layout') === 'list' ? 'list' : 'grid'
  const hasCollections = collections.length > 0

  return (
    <div className="relative mx-auto flex w-full max-w-7xl flex-col gap-6 pt-9 pb-30">

      {hasCollections && (
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-3">
            <h1 className="font-stashly text-3xl font-semibold tracking-tighter">
              Collections
            </h1>
            <Badge>
              {collections.length}
            </Badge>
          </div>
          <p className="font-stashly max-w-lg text-sm text-pretty text-muted-foreground">
            Group files without moving them. One file can sit in several
            collections.
          </p>
        </div>
        <Button className="font-stashly" onClick={() => setNewOpen(true)}>
          <AddFillIcon className="size-5" />
          New collection
        </Button>
      </div>
      )}

      {hasCollections ? (
        <>
          {view === 'list' ? (
            <div className="flex flex-col">
              <CollectionListHeader />
              {collections.map((c) => (
                <CollectionCard key={c.id} collection={c} view="list" />
              ))}
            </div>
          ) : (
            <div className={cn('grid-cards-lg grid gap-4')}>
              {collections.map((c) => (
                <CollectionCard key={c.id} collection={c} view="grid" />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <h1 className="sr-only">Collections</h1>
          <GenericEmptyState
            title="No collections yet"
            description="Create a collection to group related files together"
            icon={<NoCollectionsVector />}
            // Spans the visible content area (viewport minus the 3.5rem app
            // header) from the page top, so it centres on screen, not below
            // the page's top padding.
            className="absolute inset-x-0 top-0 h-[calc(100dvh-3.5rem)]"
          >
            <Button className="font-stashly" onClick={() => setNewOpen(true)}>
              New collection
            </Button>
          </GenericEmptyState>
        </>
      )}

      <NewCollectionDialog open={newOpen} onOpenChange={setNewOpen} />
    </div>
  )
}
