import {
  AddFoldersIcon,
  ArrowLeftFillIcon,
  UploadFileFillIcon,
  UploadFillIcon,
  UploadFolderFillIcon,
  NotificationEmptyFillIcon,
  NotificationFullFillIcon,
} from '@/components/icons'
import { useUploadCounts, useUploadFileIds } from '@/hooks/useUpload'
import { cn } from '@/utils'
import { useState } from 'react'
import {
  useLocation,
  useMatches,
  useNavigate,
  useParams,
  useRouteLoaderData,
} from 'react-router'
import { ModeToggle } from '@/components/color-mode'
import { GalleryHeaderTools } from '@/components/gallery/gallery-view-controls'
import { HomeHeaderTools } from '@/components/views/home-components/home-status-pills'
import { FileHeaderTools } from '@/components/views/item-page/file-header-tools'
import {
  Breadcrumbs,
  SettingsBreadcrumbs,
} from '@/components/core-components/breadcrumb-navigation'
import { NotificationsPanel } from '@/components/core-components/notifications/notifications-panel'
import type { Notification } from '@/types/notification.types'
import { NewFolderDialog } from '@/components/core-components/new-folder-dialog'
import { SearchRefine } from '@/components/core-components/search-refine'
import { hasHeaderFilters } from '@/components/filters/filters'
import {
  Grid,
  LayoutToggle,
  List,
  River,
  Waterfall,
} from '@/components/layout-toggle'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover'
import { Button } from '@/ui/button'
import { SidebarTrigger } from '@/ui/sidebar'
import { ButtonGroup } from '@/ui/button-group'
import { DropArea, FileList, Trigger } from '@/components/upload'
import { INVITE_CAPTION } from '@/components/views/invitations/invite-form-fields'
import { segmentedControlItemVariants } from '@/ui/segmented-control'
import type { ItemRole } from '@/utils/item-access'

export function AppHeader() {
  const { folderId, fileId } = useParams()
  let navigate = useNavigate()
  const layoutData = useRouteLoaderData('layout') as
    | { notifications?: Notification[]; user?: { rootId?: string } }
    | undefined
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const { pathname } = useLocation()
  const isImagesPage = pathname.endsWith('/images')
  const matches = useMatches()
  const isSettingsPage = matches.some((m) => m.id === 'settings')
  // Home has its own search field in the page, so the header's would repeat it.
  const isHomePage = matches.some((m) => m.id === 'stash-home')
  const notifications = layoutData?.notifications ?? []
  // At the stash root there's no `:folderId` in the URL; fall back to the
  // user's root folder so New Folder (and uploads) have a real destination.
  const rootId = layoutData?.user?.rootId
  // A folder the viewer may only look in: nothing can be added to it.
  const folder = useRouteLoaderData('stash-folder') as { role?: ItemRole } | undefined
  return (
    <header
      className={cn(
        // A size container on every page, so its controls fit the header's
        // own width (which the sidebar changes) and can never widen the page.
        'bg-background z-40 flex items-center h-14 justify-between pl-0 max-md:pl-2 pr-2 py-2 sticky top-0 shrink-0 gap-2 @container/header'
      )}
    >
      {/* Below md the sidebar is a sheet, and its own trigger sits inside it;
          this is the only way to open navigation on a phone. */}
      <SidebarTrigger
        sidebarId="default"
        size="icon"
        className="md:hidden bg-card! border-input rounded-md! shrink-0"
      />
      <Button
        variant="ghost"
        size="icon"
        className={cn('rounded-md! shrink-0', !fileId && 'hidden')}
        aria-label="Back"
        onClick={() => navigate(-1)}
      >
        <ArrowLeftFillIcon className="size-5" />
      </Button>
      {/* On a file page both the upload group and the filters render nothing,
          so the breadcrumb trail takes that slot outright — sharing the row
          with an empty flex-1 sibling would halve the width it can truncate
          against. */}
      {fileId ? (
        <Breadcrumbs />
      ) : isSettingsPage ? (
        // Settings has no uploads or search: its trail takes the slot.
        <SettingsBreadcrumbs />
      ) : isImagesPage ? (
        // Images: the page's trail plus the app search — no upload menu, and
        // no filter/sort popover (the gallery has its own view controls).
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {/* The page name keeps its text and the search gives way first. On a
              phone-width header the name steps aside (the page title says
              it) and the search may shrink past its desktop minimum. */}
          <div className="shrink-0 @max-md/header:hidden">
            <Breadcrumbs />
          </div>
          <SearchRefine searchOnly />
        </div>
      ) : (
        // The group gives way to the right-hand controls instead of drawing
        // over them: the search shrinks first, and anything still too wide is
        // clipped (x only, so focus rings above and below survive) until the
        // narrower layouts take over.
        <div className="flex min-w-0 flex-1 gap-2 items-center overflow-x-clip">
          {folder?.role !== 'read' && (
            <StashlyUpload folderId={folderId} onNewFolder={() => setNewFolderOpen(true)} />
          )}
          {/* Outside the menu: when the server refuses because the folder is
              look-only by now, the menu goes and the reason stays. */}
          <NewFolderDialog
            open={newFolderOpen}
            onOpenChange={setNewFolderOpen}
            folderId={folderId ?? rootId}
          />
          {/* Search, filter and sort in one field (⌘K opens it too). It
              replaced the classic search / Filter / Sort controls as the only
              option (owner's call, 13 Nov). */}
          {/* Home keeps ⌘K, without a trigger beside the page's own field. */}
          {hasHeaderFilters(pathname) && <SearchRefine showTrigger={!isHomePage} />}
        </div>
      )}
      <div className="flex items-center gap-2 shrink-0">
        {isImagesPage && <GalleryHeaderTools />}
        {/* Renders only on Home (it reads the home loader's data). */}
        <HomeHeaderTools />
        {/* Renders only on a file page (it reads the file loader's data). */}
        <FileHeaderTools />
        <LayoutToggle>
          <River />
          <Waterfall />
          <Grid />
          <List />
        </LayoutToggle>
        <NotificationsPanel notifications={notifications} />
        <ModeToggle />
      </div>
    </header>
  )
}

/**
 * The New panel's upload counts from the real per-status counts. The four
 * parts always add up to the total; cancelled files count toward none.
 */
function uploadStats(c: ReturnType<typeof useUploadCounts>) {
  const total = c.total - c.aborted
  const uploaded = c.itemCreated
  const failed = c.failed + c.itemFailed
  // Waiting their turn (queued, validating, paused, saving).
  const left = total - uploaded - failed - c.uploading
  return { total, uploaded, uploading: c.uploading, left, failed }
}

/** Bar segment widths, as a share of the batch's files. */
function share(part: number, total: number) {
  return total > 0 ? `${(part / total) * 100}%` : '0%'
}

/** The legend under the bar: swatch colour matches its bar segment. */
function UploadStat({
  label,
  value,
  swatch,
  alert = false,
}: {
  label: string
  value: number
  swatch: string
  alert?: boolean
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-[2px]', swatch)}
      />
      <dt
        className={cn(
          'text-xs',
          alert && value > 0 ? 'text-destructive' : 'text-muted-foreground'
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          'text-xs tabular-nums',
          value === 0 && 'text-muted-foreground',
          alert && value > 0 && 'text-destructive'
        )}
      >
        {value}
      </dd>
    </div>
  )
}

/** A New panel action, drawn as a color-mode switch tile. */
const NEW_TILE = cn(
  segmentedControlItemVariants({ size: 'tile' }),
  // border-0: the upload Trigger brings its own border, which the switch has not.
  'w-full border-0 text-foreground hover:bg-card'
)

function StashlyUpload({
  folderId,
  onNewFolder,
}: {
  folderId: string | undefined
  onNewFolder: () => void
}) {
  const hasUploads = useUploadFileIds().length > 0
  const counts = useUploadCounts()
  const { uploading } = counts
  const stats = uploadStats(counts)
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  if (location.pathname.includes('files')) {
    return null
  }

  return (
    <ButtonGroup className="rounded-md">
      <Popover modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger className="cursor-pointer" asChild>
          {/* The one primary control in the bar (canvas 09cb5e38: "indigo
              only on New"). Icon only once the header is narrow. */}
          <Button
            aria-label="New and upload"
            className="touch-target-wide shrink-0 gap-1.5 rounded-md hover:cursor-pointer data-[state=open]:bg-primary/90 @max-md/header:size-9 @max-md/header:px-0"
          >
            <UploadFillIcon aria-hidden className="size-5!" />
            <span className="@max-md/header:hidden">New</span>
            {/* Uploads running. Square-ish, not a dot: no round shapes. */}
            {uploading > 0 && (
              <span
                aria-hidden
                className="absolute top-1.5 right-1.5 size-1.5 rounded-[2px] bg-primary-foreground"
              />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={8}
          // As in the color-mode switch: focusing the first tile on open drew
          // the white keyboard ring. Tab still reaches the tiles.
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="w-90 max-w-[calc(100vw-2rem)] rounded-3xl border-input bg-card p-2 font-stashly shadow-stashly"
        >
          {/* The drop target the floating upload panel used to be: files and
              folders (several at once) dropped anywhere on this panel upload
              into the current folder. Nowhere else changes. */}
          <DropArea
            folderId={folderId}
            data-testid="upload-drop-area"
            className="flex aspect-auto flex-col place-items-stretch gap-4 rounded-2xl border-0 p-2"
          >
          {/* The color-mode switch's track and tiles, as the owner asked. These
              are actions, not a choice, so they stay buttons (and labels for
              the file pickers) that only look like the switch. */}
          <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border/60 bg-muted p-0.75">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                onNewFolder()
              }}
              className={NEW_TILE}
            >
              <AddFoldersIcon aria-hidden />
              New folder
            </button>
            <Trigger id="upload-files" folderId={folderId} className={NEW_TILE}>
              <UploadFileFillIcon aria-hidden />
              Upload files
            </Trigger>
            <Trigger
              id="upload-folder"
              folderId={folderId}
              webkitdirectory=""
              className={NEW_TILE}
            >
              <UploadFolderFillIcon aria-hidden />
              Upload folder
            </Trigger>
          </div>
          {/* Hidden while the session has no uploads. */}
          {hasUploads && (
            <section className="flex flex-col gap-2.5">
              {/* Batch progress by file count: caption and uploaded/total on
                  one line, a segmented bar, then the other counts. No nested
                  box, and no corner rounder than 2px (owner, 14 Nov). */}
              <div className="flex flex-col gap-2 px-1">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className={INVITE_CAPTION}>Uploads</h3>
                  <span className="text-sm tabular-nums">
                    {stats.uploaded}
                    <span className="text-muted-foreground">
                      {' / '}
                      {stats.total}
                    </span>
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Files uploaded"
                  aria-valuemin={0}
                  aria-valuemax={stats.total}
                  aria-valuenow={stats.uploaded}
                  className="flex h-1.5 w-full gap-px overflow-hidden rounded-[2px] bg-muted"
                >
                  <span
                    className="bg-primary"
                    style={{ width: share(stats.uploaded, stats.total) }}
                  />
                  <span
                    className="bg-primary/40"
                    style={{ width: share(stats.uploading, stats.total) }}
                  />
                  <span
                    className="bg-destructive"
                    style={{ width: share(stats.failed, stats.total) }}
                  />
                </div>
                <dl className="flex flex-wrap gap-x-4 gap-y-1">
                  <UploadStat
                    label="Uploading"
                    value={stats.uploading}
                    swatch="bg-primary/40"
                  />
                  <UploadStat
                    label="Left"
                    value={stats.left}
                    swatch="bg-muted-foreground/30"
                  />
                  <UploadStat
                    label="Failed"
                    value={stats.failed}
                    swatch="bg-destructive"
                    alert
                  />
                </dl>
              </div>
              {/* The upload list's own rows: each keeps its status, error
                  tooltip, progress ring and hover controls. */}
              <FileList className="h-full" />
            </section>
          )}
          </DropArea>
        </PopoverContent>
      </Popover>
    </ButtonGroup>
  )
}
