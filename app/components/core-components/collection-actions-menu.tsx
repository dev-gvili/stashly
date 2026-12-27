import { useRef } from 'react'
import { Link } from 'react-router'
import { RenameCollectionDialog } from '@/components/core-components/collection-dialogs'
import { RefusalNote } from '@/components/core-components/refusal-note'
import {
  AddIcon,
  CollectionFillIcon,
  MoreMenuFillIcon,
  RemoveSquareIcon,
  RenameFillIcon,
  TrashFillIcon,
} from '@/components/icons'
import useConfirm from '@/hooks/useConfirm'
import { useCollectionMutations, useCollectionReply } from '@/hooks/useCollectionMutations'
import { useRefusal } from '@/hooks/useRefusal'
import { Button } from '@/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu'
import { cn } from '@/utils/styles'

interface CollectionActionsMenuProps {
  collection: { id: string; name: string; itemCount: number }
  /** `card`: Open + Add items on top. `detail`: Add items is already the page CTA. */
  variant?: 'card' | 'detail'
  /** Where Open and Add items go (card variant). */
  openHref?: string
  addHref?: string
  className?: string
}

function plural(n: number) {
  return `${n} ${n === 1 ? 'file' : 'files'}`
}

/**
 * The ⋯ menu shared by the index card and the collection page. Lists only
 * actions that work; Empty is disabled at 0 files. Destructive actions confirm
 * first and say the files stay in the stash.
 *
 * @example
 * <CollectionActionsMenu collection={{ id, name, itemCount }} variant="detail" />
 */
export function CollectionActionsMenu({
  collection,
  variant = 'card',
  openHref,
  addHref,
  className,
}: CollectionActionsMenuProps) {
  const { open } = useConfirm()
  const { empty, trash } = useCollectionMutations()
  const detail = variant === 'detail'
  const trigger = useRef<HTMLButtonElement>(null)
  const refusal = useRefusal(useCollectionReply('menu', collection.id).data)

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          variant={detail ? 'outline' : 'ghost'}
          size="icon"
          aria-label="Collection actions"
          className={cn('touch-target-wide size-8', detail && 'size-9 bg-card border-input', className)}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreMenuFillIcon className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <RefusalNote anchor={trigger} {...refusal} />
      <DropdownMenuContent
        align="end"
        className="font-stashly w-55"
        onClick={(e) => e.stopPropagation()}
      >
        {!detail && openHref && (
          <DropdownMenuItem asChild>
            <Link to={openHref}>
              <CollectionFillIcon className="size-4 text-current" />
              Open
            </Link>
          </DropdownMenuItem>
        )}
        {!detail && addHref && (
          <DropdownMenuItem asChild>
            <Link to={addHref}>
              <AddIcon className="size-4 text-current" />
              Add items
            </Link>
          </DropdownMenuItem>
        )}
        <RenameCollectionDialog collection={collection}>
          <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
            <RenameFillIcon className="size-4 text-current" />
            Rename
          </DropdownMenuItem>
        </RenameCollectionDialog>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={collection.itemCount === 0}
          onSelect={() =>
            open({
              variant: 'destructive',
              title: `Empty “${collection.name}”?`,
              description: `Removes all ${plural(collection.itemCount)} from this collection. The files stay in your stash.`,
              confirmText: 'Empty collection',
              onConfirm: () => empty(collection),
            })
          }
        >
          <RemoveSquareIcon className="size-4 text-current" />
          Empty collection
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() =>
            open({
              variant: 'destructive',
              title: `Move “${collection.name}” to trash?`,
              description: `You can restore the collection from Trash. The ${plural(collection.itemCount)} in it stay in your stash.`,
              confirmText: 'Move to trash',
              onConfirm: () => trash(collection),
            })
          }
        >
          <TrashFillIcon className="size-4 text-current" />
          Move to trash
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
