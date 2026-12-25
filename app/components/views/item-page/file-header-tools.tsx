import { RenameDialog } from '@/components/core-components/rename-dialog'
import { ShareDialog } from '@/components/core-components/share-dialog'
import {
  CollectionFillIcon,
  DetailsFillIcon,
  DownloadFillIcon,
  HeartIcon,
  LinkIcon,
  LoaderIcon,
  MoreMenuFillIcon,
  MoveFillIcon,
  PinFillIcon,
  RenameFillIcon,
  ShareItemFillIcon,
  TrashFillIcon,
} from '@/components/icons'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  useSidebar,
} from '@/components/ui'
import { useClipboard } from '@/hooks'
import { useFavorite } from '@/hooks/useFavorite'
import { usePinItem } from '@/hooks/usePinItem'
import type { StashItemPanel, StashPin } from '@/types/stash.types'
import { LOST_REPLY_MESSAGE } from '@/utils/lost-reply'
import { cn } from '@/utils/styles'
import React from 'react'
import { href, useFetcher, useNavigate, useParams, useRouteLoaderData } from 'react-router'

/** What the file actions need from the file page's loader (`getFileItem`). */
type FileToolbarItem = Pick<StashItemPanel, 'id' | 'name' | 'favorites' | 'owner'> & {
  /** The file's folder (an `Item` column the loader returns): Tripwire's findings link into the file with it. */
  parentId?: string | null
  status?: string
  pins?: Pick<StashPin, 'pinnedById'>[]
}

/**
 * The file page's slot in the app header, beside notifications: favorite, pin,
 * download, copy link, and a menu with share, add to collection, rename, move
 * and trash. It reads the file page's loader (`stash-file`) and renders
 * nothing anywhere else, like `HomeHeaderTools` and `GalleryHeaderTools`.
 *
 * It used to sit at the bottom of the details panel, so closing the panel hid
 * every action. On a phone, download and copy link move into the menu so the header keeps its width. Both sides switch on the same
 * viewport breakpoint in CSS (`max-md:hidden` inline, `md:hidden` in the
 * menu): the menu renders in a portal, outside the header's container
 * queries, and CSS is right before hydration too, where `useIsMobile` isn't.
 */
export function FileHeaderTools() {
  const data = useRouteLoaderData('stash-file') as
    | { item?: FileToolbarItem; src?: string; kind?: string | null }
    | undefined
  if (!data?.item || !data.src) return null
  // Keyed by item: moving to the next file (sibling navigation) starts fresh
  // favorite, dialog and download state instead of carrying the last file's.
  return (
    <FileActions
      key={data.item.id}
      item={data.item}
      url={data.src}
      isVideo={data.kind === 'video'}
    />
  )
}

/** The app sidebar's surface (and the details panel's below it): no ring, 12px corner. */
const frame = 'flex h-9 shrink-0 items-center gap-0.5 rounded-lg bg-sidebar dark:bg-card/50 px-1'

function ToolButton({
  label,
  children,
  onClick,
  active,
  disabled,
  className,
}: {
  label: string
  children: React.ReactNode
  onClick?: () => void
  active?: boolean
  disabled?: boolean
  className?: string
}) {
  return (
    <Tooltip content={label} side="bottom" align="center" aria-disabled={disabled} asChild>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          // `!` so these replace the ghost variant's `hover:bg-card!` /
          // `hover:text-foreground!`: no hover square on the toolbar, and an
          // active button keeps its colour under the pointer.
          'rounded-md! text-muted-foreground hover:text-foreground! hover:bg-transparent! data-[state=open]:bg-transparent',
          active && 'text-primary! hover:text-primary!',
          className
        )}
      >
        {children}
      </Button>
    </Tooltip>
  )
}

const menuItem = 'font-stashly text-sidebar-foreground justify-start px-1.5 hover:bg-transparent pointer-coarse:portrait:min-h-11'

/**
 * Trashes the file and leaves its page: a trashed file opens nowhere, and
 * staying showed it as if nothing had happened. A refusal comes back as
 * `{ success: false, error }` and keeps the person here. So does a request that
 * got no reply; `ConnectionNotice` speaks for that one, and its reload or its
 * "Try again" may show later that the file did go to Trash.
 */
function useTrashFile(item: FileToolbarItem) {
  const fetcher = useFetcher<{ success?: boolean; error?: string }>()
  const navigate = useNavigate()
  const { me = '', folderId } = useParams()
  const waiting = React.useRef(false)
  const [leaving, setLeaving] = React.useState(false)
  const refused = fetcher.data?.success === false
  const lost = refused && fetcher.data?.error === LOST_REPLY_MESSAGE

  const leave = () => {
    setLeaving(true)
    // Someone else's folder may not be readable; a shared file came from Shares.
    const parentId = item.owner.id === me ? (item.parentId ?? folderId) : null
    navigate(
      parentId
        ? href('/:me/stash/folders/:folderId', { me, folderId: parentId })
        : href('/:me/stash/shares', { me }),
      { replace: true }
    )
  }

  React.useEffect(() => {
    if (!waiting.current || fetcher.state === 'submitting') return
    waiting.current = false
    if (!refused) leave()
  }, [fetcher.state, refused])

  React.useEffect(() => {
    if (lost && !leaving && item.status === 'trashed') leave()
  }, [lost, item.status])

  const pending = leaving || fetcher.state !== 'idle'
  return {
    pending,
    error: refused && !lost && !pending ? (fetcher.data?.error ?? 'Trash failed') : null,
    trash: () => {
      if (pending) return
      waiting.current = true
      fetcher.submit(
        { intent: 'trash_item', selectedItem: item.id },
        { method: 'POST', action: href('/api/items') }
      )
    },
  }
}

function FileActions({
  item,
  url,
  isVideo,
}: {
  item: FileToolbarItem
  url: string
  isVideo: boolean
}) {
  const { trash, pending: trashing, error: trashError } = useTrashFile(item)
  const panel = useSidebar('item_panel')
  const alreadyFavorited = item.favorites?.some((f) => f.favoritedBy.id === item.owner.id) ?? false
  const { favorited, toggle } = useFavorite(item.id, alreadyFavorited)
  // A pin is per user: `:me` is the signed-in user (meMiddleware checks it).
  const { me } = useParams()
  const alreadyPinned = item.pins?.some((p) => p.pinnedById === me) ?? false
  const { pinned, toggle: togglePin, isPending: pinPending } = usePinItem(item.id, alreadyPinned)
  const [shareOpen, setShareOpen] = React.useState(false)
  const { copy: copyLink, copied: linkCopied } = useClipboard()

  const [isDownloading, setIsDownloading] = React.useState(false)
  const handleDownload = React.useCallback(async () => {
    if (isDownloading) return
    setIsDownloading(true)
    try {
      // Cross-origin S3 URL: `<a download>` is ignored across origins, so the
      // bytes go through a blob URL.
      const res = await fetch(url)
      const blob = await res.blob()
      const objectUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = objectUrl
      a.download = item.name
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(objectUrl)
    } finally {
      setIsDownloading(false)
    }
  }, [url, item.name, isDownloading])

  return (
    // md:w-50 lines the toolbar's left edge up with the details panel below:
    // the panel is 18rem (288px) wide, and notifications + color mode beside
    // the toolbar take 2 × 36px plus 2 × 8px gaps, leaving 200px.
    <div
      className={cn(frame, 'relative md:w-50 md:justify-between')}
      role="toolbar"
      aria-label="File actions"
    >
      <ToolButton
        label={favorited ? 'Remove from Favorites' : 'Add to Favorites'}
        active={favorited}
        onClick={toggle}
      >
        <HeartIcon className={cn('size-5', favorited && 'fill-primary text-primary')} />
      </ToolButton>
      <ToolButton
        label={pinned ? 'Unpin' : 'Pin'}
        active={pinned}
        onClick={togglePin}
        disabled={pinPending}
      >
        {/* Unpinned: body at 50% and needle full, the same weight as the
            toolbar's other duotone icons (download's box is 50%, its arrow
            full). Pinned: the icon as drawn, body solid, like the filled heart. */}
        <PinFillIcon
          className={cn(
            'size-5',
            !pinned && '[&>path:first-child]:opacity-50 [&>path:last-child]:opacity-100'
          )}
        />
      </ToolButton>
      {/* Opened from the menu's Share item; outside the menu so it outlives it. */}
      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        itemId={item.id}
        itemName={item.name}
        itemType="file"
        parentId={item.parentId}
      />
      <ToolButton
        label="Download"
        onClick={handleDownload}
        disabled={isDownloading}
        className="max-md:hidden"
      >
        <DownloadFillIcon className="size-5" />
      </ToolButton>
      <ToolButton
        label={linkCopied ? 'Copied!' : 'Copy link'}
        onClick={() => copyLink(url)}
        className="max-md:hidden"
      >
        <LinkIcon className="size-5" />
      </ToolButton>
      <DropdownMenu modal={false}>
        {/* Closing the menu focuses the button, whose tooltip would then cover
            the note below. */}
        <Tooltip
          content="More"
          side="bottom"
          align="center"
          className={trashing || trashError ? 'hidden' : undefined}
          asChild
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="rounded-md! text-muted-foreground hover:text-foreground hover:bg-transparent data-[state=open]:bg-transparent data-[state=open]:text-accent-foreground"
              aria-label="More"
              disabled={trashing}
            >
              {trashing ? (
                <LoaderIcon className="size-5 animate-spin" />
              ) : (
                <MoreMenuFillIcon className="size-5" />
              )}
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="flex-col flex rounded-md shadow-stashly overflow-hidden font-stashly border border-input p-2 bg-sidebar max-w-max"
        >
          {/* The other stages carry a panel button of their own. */}
          {isVideo && (
            <DropdownMenuItem
              className={menuItem}
              onSelect={() => (panel.isMobile ? panel.setOpenMobile(true) : panel.toggleSidebar())}
            >
              <DetailsFillIcon className="size-5 text-current" /> Details
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className={menuItem} onSelect={() => setShareOpen(true)}>
            <ShareItemFillIcon className="size-5 text-current" /> Share
          </DropdownMenuItem>
          {/* The two inline actions a phone hides, offered here instead. */}
          <DropdownMenuItem
            className={cn(menuItem, 'md:hidden')}
            disabled={isDownloading}
            onSelect={handleDownload}
          >
            <DownloadFillIcon className="size-5 text-current" /> Download
          </DropdownMenuItem>
          <DropdownMenuItem className={cn(menuItem, 'md:hidden')} onSelect={() => copyLink(url)}>
            <LinkIcon className="size-5 text-current" /> {linkCopied ? 'Copied!' : 'Copy link'}
          </DropdownMenuItem>
          <DropdownMenuItem className={menuItem}>
            <CollectionFillIcon className="size-5 text-current" /> Add to collection
          </DropdownMenuItem>
          <RenameDialog
            defaultName={item.name}
            intent="rename_item"
            extraData={{ itemId: item.id }}
            action="/api/items"
            title="Rename item"
          >
            <DropdownMenuItem
              className={menuItem}
              onSelect={(e) => e.preventDefault()}
              onClick={(e) => e.stopPropagation()}
            >
              <RenameFillIcon className="text-current size-5!" /> Rename
            </DropdownMenuItem>
          </RenameDialog>
          <DropdownMenuItem className={menuItem}>
            <MoveFillIcon className="text-current size-5" /> Move
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            className={menuItem}
            disabled={trashing}
            onSelect={trash}
          >
            <TrashFillIcon className="size-5 text-current" /> Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {(trashing || trashError) && (
        <p
          role={trashError ? 'alert' : 'status'}
          className={cn(
            'absolute top-full right-0 z-50 mt-2 w-max max-w-64 rounded-md border border-input bg-popover px-3 py-2 font-stashly text-sm shadow-stashly',
            trashError ? 'text-destructive' : 'text-popover-foreground'
          )}
        >
          {trashError ?? 'Moving to Trash…'}
        </p>
      )}
    </div>
  )
}
