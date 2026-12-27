// app/components/stash/item-card-actions.tsx
import React from 'react'
import { useFetcher, useNavigate, href } from 'react-router'
import { useItemCard } from '@/hooks/useItemCard'
import { useItemAccess } from '@/hooks/useItemAccess'
import { useFreshReply, useRefusal } from '@/hooks/useRefusal'
import { usePinItem } from '@/hooks/usePinItem'
import { useFavorite } from '@/hooks/useFavorite'
import { useLockItem } from '@/hooks/useLockItem'
import { useDownloadItems } from '@/hooks/useDownloadItems'
import { useItemUrl } from '@/hooks/useItemUrl'
import useConfirm from '@/hooks/useConfirm'
import { toFavorite } from '@/utils/converters'
import { cn } from '@/utils/styles'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu'
import { ScrollArea } from '@/ui/scroll-area'
import { Button } from '@/ui/button'
import { MoveToFolderDialog } from '@/components/core-components/move-to-folder-dialog'
import { ShareDialog } from '@/components/core-components/share-dialog'
import { ItemActivityDrawer } from '@/components/core-components/item-activity-drawer'
import {
  ShareItemFillIcon,
  ActivityFillIcon,
  CopyFillIcon,
  DownloadFillIcon,
  DetailsFillIcon,
  GroupFillIcon,
  HeartFillIcon,
  LockFillIcon,
  MoreMenuFillIcon,
  MinusFillIcon,
  MoveFillIcon,
  PinFillIcon,
  PreviewIcon,
  RenameFillIcon,
  RestoreIcon,
  TrashFillIcon,
  UnlockFillIcon,
} from '@/components/icons'
import { RefusalNote } from '@/components/core-components/refusal-note'
import { LeaveItemDialog } from '@/components/core-components/leave-item-dialog'
import { RenameDialog } from '@/components/core-components/rename-dialog'

// -- What the rows share -----------------------------------------------------

/**
 * The menu's rows unmount when it closes, before the server has answered. So
 * they send through the menu's own fetcher, which stays with the card, and the
 * menu's button says why when an action is refused.
 */
const MenuContext = React.createContext<{
  submit: (fields: Record<string, string>, action: string) => void
  showRefusal: (reply: unknown) => void
} | null>(null)

function useMenu() {
  const menu = React.useContext(MenuContext)
  if (!menu) throw new Error('A card menu row must be inside <Actions>')
  return menu
}

// -- Group primitive ---------------------------------------------------------

interface GroupProps extends React.ComponentPropsWithoutRef<
  typeof DropdownMenuGroup
> {
  label?: React.ReactNode
}

function Group({ label, children, className, ...props }: GroupProps) {
  return (
    <DropdownMenuGroup className={className} {...props}>
      {label && (
        <DropdownMenuLabel className="text-xs font-stashly text-muted-foreground">
          {label}
        </DropdownMenuLabel>
      )}
      {children}
    </DropdownMenuGroup>
  )
}

// -- Item primitive ----------------------------------------------------------

type ItemProps = React.ComponentPropsWithoutRef<typeof DropdownMenuItem>

const Item = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuItem>,
  ItemProps
>(({ className, ...props }, ref) => (
  <DropdownMenuItem
    ref={ref}
    className={cn(
      'font-stashly bg-transparent text-sidebar-foreground justify-start hover:bg-transparent hover:cursor-pointer [&_svg]:size-5!',
      className
    )}
    {...props}
  />
)) as React.ForwardRefExoticComponent<
  ItemProps & React.RefAttributes<React.ComponentRef<typeof DropdownMenuItem>>
>
Item.displayName = 'Actions.Item'

// -- Sub-components ----------------------------------------------------------

/** Opens the item's page, as a click on its card does. */
function Preview(props: ItemProps) {
  const { id, type, parentId, user, searchParams } = useItemCard()
  const navigate = useNavigate()
  const itemUrl = useItemUrl()
  return (
    <Item
      {...props}
      onClick={(e) => {
        e.stopPropagation()
        const to = itemUrl({ type, id, parentId: parentId || '', ownerId: user.id })
        navigate(`${to}?layout=${searchParams.get('layout') ?? 'grid'}`)
        props.onClick?.(e)
      }}
    >
      <PreviewIcon className="text-current" />
      Preview
    </Item>
  )
}

/** Saves the file, as the selection toolbar does. A folder can't be downloaded yet. */
function Download(props: ItemProps) {
  const { id, type } = useItemCard()
  const { download, isDownloading } = useDownloadItems()
  const { showRefusal } = useMenu()
  return (
    <Item
      {...props}
      disabled={type !== 'file' || isDownloading}
      onClick={(e) => {
        e.stopPropagation()
        void download([id]).then(showRefusal)
        props.onClick?.(e)
      }}
    >
      <DownloadFillIcon className="text-current" />
      Download
    </Item>
  )
}

// NOT CONNECTED YET, don't delete. Hidden until the server can copy an item
// (`/api/items` has no copy action); then give the row an onClick and set this
// to true. docs/ui-debt.md, item 34.
const COPY_CONNECTED: boolean = false

function Copy(props: ItemProps) {
  if (!COPY_CONNECTED) return null
  return (
    <Item {...props}>
      <CopyFillIcon className="text-current" />
      Copy
    </Item>
  )
}

function Move(props: ItemProps) {
  const [open, setOpen] = React.useState(false)
  const { id, name, type, parentId, driveId, thumbnails, parent } =
    useItemCard()
  const thumbnailUrl = thumbnails?.[0]?.url?.startsWith('#')
    ? null
    : (thumbnails?.[0]?.url ?? null)

  return (
    <>
      <Item
        {...props}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
          props.onClick?.(e)
        }}
      >
        <MoveFillIcon className="text-current" />
        Move
      </Item>
      <MoveToFolderDialog
        open={open}
        onOpenChange={setOpen}
        itemId={id}
        itemName={name}
        itemType={type === 'folder' ? 'folder' : 'file'}
        sourceParentId={parentId}
        sourceParentName={parent?.name ?? null}
        driveId={driveId}
        thumbnailUrl={thumbnailUrl}
      />
    </>
  )
}

function Rename(props: ItemProps) {
  let { id, name } = useItemCard()
  return (
    <RenameDialog
      defaultName={name}
      intent="rename_item"
      extraData={{ itemId: id }}
      action="/api/items"
      title="Rename item"
    >
      <Item
        {...props}
        onSelect={(e) => {
          e.preventDefault()
        }}
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <RenameFillIcon className="text-current" />
        Rename
      </Item>
    </RenameDialog>
  )
}

// NOT CONNECTED YET, don't delete. Hidden until a card can open the details
// panel (`ItemPanel` is on the file page only); then give the row an onClick and
// set this to true. docs/ui-debt.md, item 34.
const DETAILS_CONNECTED: boolean = false

function Details(props: ItemProps) {
  if (!DETAILS_CONNECTED) return null
  return (
    <Item {...props}>
      <DetailsFillIcon className="text-current" />
      Details
    </Item>
  )
}

// -- Favorite ----------------------------------------------------------------

function Favorite(props: ItemProps) {
  const { id, favorites, user } = useItemCard()
  const initiallyFavorited = toFavorite({ favorites, userId: user?.id })
  const { favorited, toggle, isPending } = useFavorite(id, initiallyFavorited)

  return (
    <Item
      {...props}
      disabled={isPending}
      onClick={(e) => {
        // No preventDefault: it is what kept the menu open after the click.
        e.stopPropagation()
        toggle()
        props.onClick?.(e)
      }}
    >
      <HeartFillIcon className="text-current" />
      {favorited ? 'Unfavorite' : 'Favorite'}
    </Item>
  )
}

// -- Pin ---------------------------------------------------------------------

function Pin(props: ItemProps) {
  const { id, pins, user } = useItemCard()
  const initiallyPinned =
    Array.isArray(pins) && pins.some((p) => p.pinnedById === user?.id)
  const { pinned, toggle, isPending } = usePinItem(id, initiallyPinned)

  return (
    <Item
      {...props}
      disabled={isPending}
      onClick={(e) => {
        // No preventDefault: it is what kept the menu open after the click.
        e.stopPropagation()
        toggle()
        props.onClick?.(e)
      }}
    >
      <PinFillIcon className="text-current" />
      {pinned ? 'Unpin' : 'Pin'}
    </Item>
  )
}

// -- Lock --------------------------------------------------------------------

function Lock(props: ItemProps) {
  const { id, locked: itemLock, user } = useItemCard()
  const initiallyLocked = itemLock?.lockedById === user?.id
  const { locked, toggle, isPending } = useLockItem(id, initiallyLocked)

  return (
    <Item
      {...props}
      disabled={isPending}
      onClick={(e) => {
        // No preventDefault: it is what kept the menu open after the click.
        e.stopPropagation()
        toggle()
        props.onClick?.(e)
      }}
    >
      {locked ? (
        <LockFillIcon className="text-current" />
      ) : (
        <UnlockFillIcon className="text-current" />
      )}
      {locked ? 'Unlock' : 'Lock'}
    </Item>
  )
}

// -- Share -------------------------------------------------------------------

// NOT CONNECTED YET, don't delete. A collection has no Share until the page
// behind a share link can show one (`share-visit-actions.ts` answers
// "unsupported"); then set this to true. docs/ui-debt.md, item 35.
const COLLECTION_LINKS_CONNECTED: boolean = false

function Share(props: ItemProps) {
  const [open, setOpen] = React.useState(false)
  const { id, name, type, parentId } = useItemCard()
  const { canEdit } = useItemAccess()
  const itemType = type === 'folder' ? 'folder' : 'file'
  if (!canEdit) return null
  if (type === 'collection' && !COLLECTION_LINKS_CONNECTED) return null

  return (
    <>
      <Item
        {...props}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
          props.onClick?.(e)
        }}
      >
        <ShareItemFillIcon className="text-current" />
        Share
      </Item>
      <ShareDialog
        open={open}
        onOpenChange={setOpen}
        itemId={id}
        itemName={name}
        itemType={itemType}
        parentId={parentId}
      />
    </>
  )
}

// -- Invite ------------------------------------------------------------------

function Invite(props: ItemProps) {
  const [open, setOpen] = React.useState(false)
  const { id, name, parentId } = useItemCard()

  return (
    <>
      <Item
        {...props}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
          props.onClick?.(e)
        }}
      >
        <GroupFillIcon className="text-current" />
        Invite
      </Item>
      <ShareDialog
        itemId={id}
        itemName={name}
        itemType="file"
        parentId={parentId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

// -- Activity ----------------------------------------------------------------

function Activity(props: ItemProps) {
  const [open, setOpen] = React.useState(false)
  const { id } = useItemCard()

  return (
    <>
      <Item
        {...props}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
          props.onClick?.(e)
        }}
      >
        <ActivityFillIcon className="text-current" />
        Activity
      </Item>
      <ItemActivityDrawer itemId={id} open={open} onOpenChange={setOpen} />
    </>
  )
}

// -- Trash -------------------------------------------------------------------

function Trash(props: ItemProps) {
  const { submit } = useMenu()
  const { id } = useItemCard()

  return (
    <Item
      variant="destructive"
      {...props}
      className={cn('mt-2 items-start hover:cursor-pointer', props.className)}
      onClick={(e) => {
        // No preventDefault: it is what kept the menu open after the click.
        e.stopPropagation()
        submit({ intent: 'trash_item', selectedItem: id }, href('/api/items'))
        props.onClick?.(e)
      }}
    >
      <TrashFillIcon className="text-current" />
      <span className="text-nowrap shrink-0">Trash</span>
    </Item>
  )
}

// -- Restore -----------------------------------------------------------------

function Restore(props: ItemProps) {
  const { submit } = useMenu()
  const { id } = useItemCard()

  return (
    <Item
      {...props}
      onClick={(e) => {
        e.stopPropagation()
        submit({ intent: 'restore_item', selectedItem: id }, href('/api/items'))
        props.onClick?.(e)
      }}
    >
      <RestoreIcon className="text-current" />
      Restore
    </Item>
  )
}

// -- Delete ------------------------------------------------------------------

function Delete(props: ItemProps) {
  const { submit } = useMenu()
  const { id, name } = useItemCard()
  const onDelete = React.useCallback(() => {
    submit({ intent: 'delete_item', selectedItem: id }, href('/api/items'))
  }, [id, submit])
  const { open } = useConfirm(onDelete)

  return (
    <Item
      variant="destructive"
      {...props}
      onClick={(e) => {
        e.stopPropagation()
        open({
          variant: 'destructive',
          title: `Are you sure you want to delete ${name}?`,
          description:
            'This action cannot be undone, deleted items cannot be restored.',
          confirmText: 'Delete',
        })
        props.onClick?.(e)
      }}
    >
      <TrashFillIcon className="text-current" />
      <span>Delete</span>
    </Item>
  )
}

// -- Leave -------------------------------------------------------------------

/** Gives up what someone shared, with a copy first for whoever wants one. */
function Leave(props: ItemProps) {
  const [open, setOpen] = React.useState(false)
  const { id, name } = useItemCard()

  return (
    <>
      <Item
        variant="destructive"
        {...props}
        className={cn('mt-2 items-start hover:cursor-pointer', props.className)}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
          props.onClick?.(e)
        }}
      >
        <MinusFillIcon className="text-current" />
        <span className="text-nowrap shrink-0">Leave</span>
      </Item>
      <LeaveItemDialog open={open} onOpenChange={setOpen} itemId={id} itemName={name} />
    </>
  )
}

// -- RemoveFromCollection ----------------------------------------------------

interface RemoveFromCollectionProps extends ItemProps {
  collectionId: string
}

function RemoveFromCollection({
  collectionId,
  ...props
}: RemoveFromCollectionProps) {
  const { submit } = useMenu()
  const { id, name } = useItemCard()
  const onRemove = React.useCallback(() => {
    submit(
      { intent: 'remove_item_from_collection', itemId: id, collectionId },
      href('/api/collections')
    )
  }, [id, collectionId, submit])
  const { open } = useConfirm(onRemove)

  return (
    <Item
      variant="destructive"
      {...props}
      className={cn('mt-2 items-center hover:cursor-pointer', props.className)}
      onClick={(e) => {
        e.stopPropagation()
        open({
          variant: 'destructive',
          title: `Remove ${name} from this collection?`,
          description:
            'The item stays in your stash; it just leaves this collection.',
          confirmText: 'Remove',
        })
        props.onClick?.(e)
      }}
    >
      <MinusFillIcon className="text-current" />
      <span className="text-nowrap shrink-0">Remove</span>
    </Item>
  )
}

// -- Root --------------------------------------------------------------------

/**
 * Keeps the last Favorite, Pin and Lock answers after the menu closes and its
 * rows unmount. A list doesn't take in reloaded rows (`usePagination`), so
 * without this the next opening offered the action just done. It also passes on why
 * one was refused, which comes after the menu closed.
 */
function ToggleMemory({
  itemId,
  onReply,
}: {
  itemId: string
  onReply: (reply: unknown) => void
}) {
  useFreshReply(
    [useFavorite(itemId).reply, usePinItem(itemId).reply, useLockItem(itemId).reply],
    onReply
  )
  return null
}

interface ActionsRootProps extends React.ComponentPropsWithoutRef<
  typeof Button
> {
  children?: React.ReactNode
}

function ActionsRoot({ children, ...triggerProps }: ActionsRootProps) {
  const fetcher = useFetcher()
  const { id, name, searchParams } = useItemCard()
  const hasChildren = React.Children.count(children) > 0
  const [wasOpened, setWasOpened] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const refusal = useRefusal(fetcher.data)
  const menu = React.useMemo(
    () => ({
      submit: (fields: Record<string, string>, action: string) =>
        void fetcher.submit(fields, { method: 'POST', action }),
      showRefusal: refusal.show,
    }),
    [fetcher.submit, refusal.show]
  )

  // Selection lives in the page URL, but every card mounts its own Actions, so
  // a `window` listener per card fires once per rendered card on a single
  // Delete press — `stopPropagation` does not stop siblings bound to the same
  // target. Exactly one card (the one holding the first selected id) installs
  // the handler, and it trashes the selection as one batch.
  // Views disagree on the encoding — list-view appends repeated params while
  // the toolbar reads one comma-joined value — so accept both.
  const selectedIds = searchParams
    .getAll('selectedItems')
    .flatMap((value) => value.split(','))
    .filter(Boolean)
  const selectedKey = selectedIds.join(',')
  const ownsDeleteShortcut = !hasChildren && selectedIds[0] === id

  React.useEffect(() => {
    if (!ownsDeleteShortcut) return
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Delete') return
      const target = event.target as HTMLElement | null
      if (
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')
      ) {
        return
      }
      event.preventDefault()
      fetcher.submit(
        { intent: 'trash_items', selectedItems: selectedKey },
        { method: 'POST', action: href('/api/items') }
      )
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [ownsDeleteShortcut, selectedKey, fetcher])

  return (
    <DropdownMenu modal={false} onOpenChange={(open) => open && setWasOpened(true)}>
      {/* Only once opened: a long list mounts nothing extra. */}
      {wasOpened && <ToggleMemory itemId={id} onReply={refusal.show} />}
      <RefusalNote anchor={triggerRef} {...refusal} />
      <DropdownMenuTrigger
        onClick={(e) => e.stopPropagation()}
        asChild
        aria-label={`Actions for ${name}`}
        // Some cards show this button on hover only: it stays for its message.
        data-refused={refusal.message ? '' : undefined}
        {...triggerProps}
      >
        <Button
          ref={triggerRef}
          size="icon-sm"
          variant="outline"
          className="touch-target-wide border-none! ring-2 ring-input p-1 size-6! rounded-sm"
        >
          <MoreMenuFillIcon className="size-4! has-[data-state=open]:text-primary" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        avoidCollisions
        className="space-y-4 w-48 rounded-md overflow-hidden font-stashly border-none ring-2 ring-accent p-2 bg-card max-w-max outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 shadow-[1px_3px_3px_0px_rgba(0,0,0,0.15)] dark:shadow-[2px_6px_6px_0_rgba(38,38,38,0.10)]"
        onCloseAutoFocus={(e) => e.preventDefault()}
        sideOffset={8}
      >
        <ScrollArea className="h-full pr-2" type="hidden">
          <section className="max-h-80 space-y-2">
            <MenuContext value={menu}>{hasChildren ? children : <DefaultMenu />}</MenuContext>
          </section>
        </ScrollArea>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The card's whole menu. In a folder someone else shared, only what the viewer
 * may do: the server refuses the rest.
 */
function DefaultMenu() {
  const { status } = useItemCard()
  const { isOwner, canEdit, canMove, canTrash } = useItemAccess()
  if (status === 'trashed') {
    return (
      <>
        <Restore />
        <Delete />
      </>
    )
  }

  return (
    <>
      <Group>
        <Preview />
        <Download />
      </Group>
      <Group label="Quick actions">
        <Favorite />
        <Pin />
      </Group>
      {canEdit && (
        <Group label="Access">
          <Share />
          {isOwner && <Lock />}
        </Group>
      )}
      {/* No heading over nothing: a viewer has only Copy here. */}
      {(COPY_CONNECTED || canMove || canEdit) && (
        <Group label="Organize">
          <Copy />
          {canMove && <Move />}
          {canEdit && <Rename />}
        </Group>
      )}
      <Group label="Information">
        <Activity />
        <Details />
      </Group>
      {canTrash && <Trash />}
    </>
  )
}

// -- Public API --------------------------------------------------------------

export const Actions: typeof ActionsRoot & {
  Default: typeof DefaultMenu
  Group: typeof Group
  Item: typeof Item
  Preview: typeof Preview
  Download: typeof Download
  Copy: typeof Copy
  Move: typeof Move
  Rename: typeof Rename
  Details: typeof Details
  Favorite: typeof Favorite
  Pin: typeof Pin
  Lock: typeof Lock
  Share: typeof Share
  Invite: typeof Invite
  Activity: typeof Activity
  Leave: typeof Leave
  Trash: typeof Trash
  Restore: typeof Restore
  Delete: typeof Delete
  RemoveFromCollection: typeof RemoveFromCollection
} = Object.assign(ActionsRoot, {
  Default: DefaultMenu,
  Group,
  Item,
  Preview,
  Download,
  Copy,
  Move,
  Rename,
  Details,
  Favorite,
  Pin,
  Lock,
  Share,
  Invite,
  Activity,
  Leave,
  Trash,
  Restore,
  Delete,
  RemoveFromCollection,
})
