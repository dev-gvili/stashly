import { useState } from 'react'
import { CollectionFillIcon } from '@/components/icons'
import { useCollectionOptions, type CollectionOption } from '@/hooks/useCollectionOptions'
import { Button } from '@/ui/button'
import { Tooltip } from '@/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu'

export type CollectionRef = CollectionOption

/**
 * The rows of an "Add to collection" menu: one per collection, or why there
 * are none. Shared by the selection toolbar and the file page's menu.
 */
export function CollectionMenuItems({
  collections,
  loading,
  onSelect,
}: ReturnType<typeof useCollectionOptions> & {
  onSelect: (collection: CollectionRef) => void
}) {
  if (loading) return <DropdownMenuItem disabled>Loading…</DropdownMenuItem>
  if (collections.length === 0)
    return <DropdownMenuItem disabled>No collections yet</DropdownMenuItem>
  return collections.map((col) => (
    <DropdownMenuItem
      key={col.id}
      onSelect={() => onSelect({ id: col.id, name: col.name })}
    >
      <CollectionFillIcon className="size-4" />
      <span className="truncate">{col.name}</span>
    </DropdownMenuItem>
  ))
}

/**
 * The selection toolbar's "Add to collection": a rail button that opens a list
 * of the user's collections. The list comes from `useCollectionOptions`.
 *
 * @example
 * <AddToCollectionMenu onSelect={(col) => addItems(col, selectedIds)} />
 */
export function AddToCollectionMenu({
  onSelect,
}: {
  onSelect: (collection: CollectionRef) => void
}) {
  const [open, setOpen] = useState(false)
  const options = useCollectionOptions(open)

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <Tooltip content="Add to collection" asChild>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Add to collection">
            <CollectionFillIcon className="size-5" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="font-stashly max-h-80 w-56 overflow-y-auto"
      >
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          Add to collection
        </DropdownMenuLabel>
        <CollectionMenuItems {...options} onSelect={onSelect} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
