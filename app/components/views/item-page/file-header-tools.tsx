import { RenameDialog } from '@/components/core-components/rename-dialog'
import { ShareDialog } from '@/components/core-components/share-dialog'
import {
  CollectionFillIcon,
  DownloadFillIcon,
  HeartIcon,
  LinkIcon,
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
} from '@/components/ui'
import { useClipboard } from '@/hooks'
import { useFavorite } from '@/hooks/useFavorite'
import { usePinItem } from '@/hooks/usePinItem'
import type { StashItemPanel, StashPin } from '@/types/stash.types'
import { cn } from '@/utils/styles'
import React from 'react'
import { href, useFetcher, useParams, useRouteLoaderData } from 'react-router'

/** What the file actions need from the file page's loader (`getFileItem`). */
type FileToolbarItem = Pick<StashItemPanel, 'id' | 'name' | 'favorites' | 'owner'> & {
  /** The file's folder (an `Item` column the loader returns): Tripwire's findings link into the file with it. */
  parentId?: string | null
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
    | { item?: FileToolbarItem; src?: string }
    | undefined
  if (!data?.item || !data.src) return null
  // Keyed by item: moving to the next file (sibling navigation) starts fresh
  // favorite, dialog and download state instead of carrying the last file's.
  return <FileActions key={data.item.id} item={data.item} url={data.src} />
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

const menuItem = 'font-stashly text-sidebar-foreground justify-start px-1.5 hover:bg-transparent'

function FileActions({ item, url }: { item: FileToolbarItem; url: string }) {
  const fetcher = useFetcher({ key: item.id })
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
      className={cn(frame, 'md:w-50 md:justify-between')}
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
        <Tooltip content="More" side="bottom" align="center" asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="rounded-md! text-muted-foreground hover:text-foreground hover:bg-transparent data-[state=open]:bg-transparent data-[state=open]:text-accent-foreground"
              aria-label="More"
            >
              <MoreMenuFillIcon className="size-5" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="flex-col flex rounded-md shadow-stashly overflow-hidden font-stashly border border-input p-2 bg-sidebar max-w-max"
        >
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
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              fetcher.submit(
                { intent: 'trash_item', selectedItem: item.id },
                { method: 'POST', action: href('/api/items') }
              )
            }}
          >
            <TrashFillIcon className="size-5 text-current" /> Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
