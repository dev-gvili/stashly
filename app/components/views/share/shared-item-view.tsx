import { Fragment } from 'react'
import { Link, href } from 'react-router'
import { ChevronRightIcon, DownloadIcon } from '@/components/icons'
import type {
  SharedEntry,
  SharedView,
  getSharedItem,
} from '@/services/share-visit-actions'
import { Button } from '@/ui/button'
import { SharedFileViewer } from './shared-file-viewer'
import { SharedItemIcon, sharedItemMeta } from './shared-item-icon'

type Shared = Extract<
  Awaited<ReturnType<typeof getSharedItem>>,
  { state: 'open' }
>

/** A file or folder opened through a share link, to look at only. */
export function SharedItemView({
  shared,
  linkId,
}: {
  shared: Shared
  linkId: string
}) {
  const { item, trail, view, canDownload } = shared
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <nav
          aria-label="Path"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm"
        >
          {trail.map((step, i) => (
            <Fragment key={step.id}>
              {i > 0 && (
                <ChevronRightIcon
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground"
                />
              )}
              {i === trail.length - 1 ? (
                <h1 dir="auto" className="min-w-0 truncate" aria-current="page">
                  {step.name}
                </h1>
              ) : (
                <Link
                  dir="auto"
                  to={href('/s/:linkId/items/:itemId', {
                    linkId,
                    itemId: step.id,
                  })}
                  className="min-w-0 truncate text-muted-foreground hover:text-foreground"
                >
                  {step.name}
                </Link>
              )}
            </Fragment>
          ))}
        </nav>
        {canDownload && item.type === 'file' && (
          <Button asChild variant="outline">
            <a
              href={href('/s/:linkId/items/:itemId/download', {
                linkId,
                itemId: item.id,
              })}
            >
              <DownloadIcon />
              Download
            </a>
          </Button>
        )}
      </div>
      {view.kind === 'folder' ? (
        <FolderList view={view} linkId={linkId} folderId={item.id} />
      ) : (
        <SharedFileViewer
          view={view}
          name={item.name}
          canDownload={canDownload}
        />
      )}
    </main>
  )
}

function FolderList({
  view,
  linkId,
  folderId,
}: {
  view: Extract<SharedView, { kind: 'folder' }>
  linkId: string
  folderId: string
}) {
  if (view.items.length === 0) {
    return (
      <p className="py-16 text-center text-sm text-muted-foreground">
        This folder is empty.
      </p>
    )
  }
  return (
    <>
      <ul className="overflow-hidden rounded-md border border-input bg-card">
        {view.items.map((entry) => (
          <FolderRow key={entry.id} entry={entry} linkId={linkId} />
        ))}
      </ul>
      {view.nextCursor && (
        <Button asChild variant="outline" className="self-center">
          <Link
            to={`${href('/s/:linkId/items/:itemId', { linkId, itemId: folderId })}?cursor=${view.nextCursor}`}
          >
            Next page
          </Link>
        </Button>
      )}
    </>
  )
}

function FolderRow({ entry, linkId }: { entry: SharedEntry; linkId: string }) {
  return (
    <li className="border-b border-input last:border-b-0">
      <Link
        to={href('/s/:linkId/items/:itemId', { linkId, itemId: entry.id })}
        className="flex min-h-11 items-center gap-3 px-4 py-3 text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
      >
        <SharedItemIcon item={entry} className="size-5 shrink-0" />
        <span dir="auto" className="min-w-0 flex-1 truncate text-left">
          {entry.name}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {sharedItemMeta(entry)}
        </span>
      </Link>
    </li>
  )
}
