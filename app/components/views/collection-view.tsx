import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { LoadMoreItems } from '@/components/core-components/buttons'
import {
  AddToCollectionDialog,
  type AddToCollectionItem,
} from '@/components/core-components/add-to-collection-dialog'
import { CollectionActionsMenu } from '@/components/core-components/collection-actions-menu'
import {
  kindOf,
  type CollectionTileItem,
} from '@/components/core-components/collection-item-card'
import { FileCardDetail } from '@/components/core-components/file-card-variants'
import { ItemCard } from '@/components/stash/item-card'
import { SelectionBar } from '@/components/core-components/selection-bar'
import {
  CollectionStats,
  KindFilterSegments,
  kindFilterOptions,
  type CollectionKind,
  type KindFilterValue,
} from '@/components/collections'
import { AddIcon, ArrowLeftFillIcon } from '@/components/icons'
import { CollectionEmptyState } from '@/components/states/collection-empty-state'
import { SelectionProvider } from '@/components/stash/selection'
import {
  useCollectionMutations,
  usePendingRemovedIds,
} from '@/hooks/useCollectionMutations'
import { useSelection } from '@/hooks/useSelection'
import type { StashItem, StashPickerItem } from '@/types/stash.types'
import { toStashItem } from '@/utils/converters'
import { Button } from '@/ui/button'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CollectionHeader {
  id: string
  name: string
  size: bigint | number
  itemCount: number
}

/**
 * A collection row. `getCollectionItems` selects whole `Item` rows, so these
 * carry `parentId` (the file page needs its folder segment) and real
 * `thumbnails` (the best stored stage, already signed).
 */
type CollectionItem = StashPickerItem & {
  parentId?: string | null
  thumbnails: StashItem['thumbnails']
}

interface CollectionViewProps {
  collection: CollectionHeader
  items: CollectionItem[]
  availableItems: AddToCollectionItem[]
  existingItemIds: string[]
  hasMore: boolean
  isLoading: boolean
  loadMore: () => void
  collectionsHref: string
}

type Tile = CollectionTileItem & { parentId: string | null; item: StashItem }

// ---------------------------------------------------------------------------
// File card menu
// ---------------------------------------------------------------------------

/** The file card's menu in a collection: Trash becomes Remove from this collection. */
function CollectionFileActions({ collectionId }: { collectionId: string }) {
  return (
    <>
      <ItemCard.Actions.Group>
        <ItemCard.Actions.Preview />
        <ItemCard.Actions.Download />
      </ItemCard.Actions.Group>
      <ItemCard.Actions.Group label="Quick actions">
        <ItemCard.Actions.Favorite />
        <ItemCard.Actions.Pin />
      </ItemCard.Actions.Group>
      <ItemCard.Actions.Group label="Access">
        <ItemCard.Actions.Share />
      </ItemCard.Actions.Group>
      <ItemCard.Actions.Group label="Information">
        <ItemCard.Actions.Activity />
        <ItemCard.Actions.Details />
      </ItemCard.Actions.Group>
      <ItemCard.Actions.RemoveFromCollection collectionId={collectionId} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * A single collection: title + meta, an Add items CTA, a kind filter
 * (swapped in place for the selection bar while files are selected), and the
 * files as tiles, each with its own actions menu.
 *
 * The kind filter works on the loaded pages. Share, the
 * shared-with avatars, "updated" and bulk Download wait on data and endpoints
 * the loader and API don't have yet.
 *
 * @example
 * <CollectionView collection={c} items={items} availableItems={a} existingItemIds={ids} … />
 */
export function CollectionView({
  collection,
  items,
  availableItems,
  existingItemIds,
  hasMore,
  isLoading,
  loadMore,
  collectionsHref,
}: CollectionViewProps) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { removeItems } = useCollectionMutations()
  const removing = usePendingRemovedIds(collection.id)

  const [kind, setKind] = useState<KindFilterValue>('all')

  const addOpen = searchParams.get('add') === '1'

  // Items still in the collection (optimistic: removals in flight are hidden).
  const tiles = useMemo<Tile[]>(
    () =>
      items
        .filter((i) => !removing.has(i.id))
        .map((i) => ({
          id: i.id,
          name: i.name,
          category: i.category,
          size: i.size,
          createdAt: i.createdAt,
          parentId: i.parentId ?? null,
          file: i.file ?? null,
          thumbnailUrl:
            i.thumbnails?.find((t) => t.url && !t.url.startsWith('#'))?.url ??
            null,
          // The app-wide file card's shape. A collection holds files only.
          item: {
            ...toStashItem({ ...i, type: 'file' }),
            parentId: i.parentId ?? null,
            thumbnails: i.thumbnails ?? [],
          },
        })),
    [items, removing]
  )

  const itemCount = Math.max(0, collection.itemCount - removing.size)

  const kindOptions = useMemo(() => {
    const counts: Partial<Record<CollectionKind, number>> = {}
    for (const t of tiles) {
      const k = kindOf(t.category)
      if (k !== 'other') counts[k] = (counts[k] ?? 0) + 1
    }
    // The helper's All sums the four kinds; All also shows files of no kind.
    return kindFilterOptions(counts).map((o) =>
      o.value === 'all' ? { ...o, count: tiles.length } : o
    )
  }, [tiles])

  // A kind whose files were all removed falls back to All.
  const activeKind = kindOptions.some((o) => o.value === kind) ? kind : 'all'

  const filtered = useMemo(
    () =>
      tiles.filter(
        (t) => activeKind === 'all' || kindOf(t.category) === activeKind
      ),
    [tiles, activeKind]
  )

  const ids = useMemo(() => filtered.map((t) => t.id), [filtered])
  // The shared selection actor (`SelectionProvider` below registers `ids`):
  // shift-click ranges and the `?selectedItems=` URL sync come with it.
  const selection = useSelection()
  const selectedCount = selection.selectedIds.length
  const isSelecting = selectedCount > 0
  const { unselectAll } = selection
  const col = { id: collection.id, name: collection.name }

  // Escape clears the selection, unless a dialog or menu is open (it closes first).
  useEffect(() => {
    if (!isSelecting) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]'))
        return
      unselectAll()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isSelecting, unselectAll])

  function setParams(update: (p: URLSearchParams) => void) {
    setSearchParams(
      (prev) => {
        update(prev)
        return prev
      },
      { preventScrollReset: true }
    )
  }

  function handleAddOpenChange(open: boolean) {
    setParams((p) => (open ? p.set('add', '1') : p.delete('add')))
  }

  // New files should be visible right away: clear the filter.
  function handleAdded() {
    setKind('all')
  }

  function removeSelected() {
    removeItems(col, selection.selectedIds)
    unselectAll()
  }

  const isEmpty = tiles.length === 0
  const addButton = (
    <Button className="font-stashly">
      <AddIcon className="size-5" />
      Add items
    </Button>
  )

  return (
    <SelectionProvider items={ids}>
    <div className="relative mx-auto flex w-full max-w-screen-2xl flex-col gap-5 px-8 pt-6 pb-30 max-sm:px-4">

      <Button
        variant="ghost"
        size="sm"
        asChild
        className="font-stashly relative self-start whitespace-nowrap"
      >
        <Link to={`${collectionsHref}?layout=grid`}>
          <ArrowLeftFillIcon className="size-4" />
          All collections
        </Link>
      </Button>

      <div className="relative flex min-w-0 flex-col gap-2">
        <h1 className="font-stashly text-3xl font-semibold tracking-tighter break-words">
          {collection.name}
        </h1>
        <CollectionStats itemCount={itemCount} size={collection.size} />
      </div>

      <div className="relative flex min-h-11 flex-wrap items-center justify-between gap-2.5">
        {isEmpty ? (
          <span />
        ) : isSelecting ? (
          <div className="min-w-0 flex-1">
            <SelectionBar
              count={selectedCount}
              allSelected={selection.allSelected}
              onToggleAll={() => selection.toggleAll()}
              onClear={() => unselectAll()}
              onRemove={removeSelected}
            />
          </div>
        ) : (
          <KindFilterSegments
            value={activeKind}
            onValueChange={setKind}
            options={kindOptions}
          />
        )}
        <div className="flex shrink-0 items-center gap-2">
          <AddToCollectionDialog
            collectionId={collection.id}
            collectionName={collection.name}
            items={availableItems}
            existingItemIds={existingItemIds}
            open={addOpen}
            onOpenChange={handleAddOpenChange}
            onAdded={handleAdded}
          >
            {addButton}
          </AddToCollectionDialog>
          <CollectionActionsMenu
            collection={{ ...col, itemCount }}
            variant="detail"
          />
        </div>
      </div>

      {isEmpty ? (
        <CollectionEmptyState variant="collection">
          <Button className="font-stashly" onClick={() => handleAddOpenChange(true)}>
            <AddIcon className="size-5" />
            Add items
          </Button>
        </CollectionEmptyState>
      ) : (
        <>
          {filtered.length === 0 ? (
            <p className="font-stashly py-12 text-center text-sm text-muted-foreground">
              Nothing in this collection matches.
            </p>
          ) : (
            <div className="grid-cards-md grid gap-3.5">
              {filtered.map((t) => (
                <FileCardDetail
                  key={t.id}
                  item={t.item}
                  actions={<CollectionFileActions collectionId={collection.id} />}
                />
              ))}
            </div>
          )}
        </>
      )}

      {hasMore && (
        <div className="flex justify-center pt-2">
          <LoadMoreItems
            loadMore={loadMore}
            isLoading={isLoading}
            hasMore={hasMore}
          />
        </div>
      )}
    </div>
    </SelectionProvider>
  )
}
