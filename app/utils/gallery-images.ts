import type { ItemCategory } from '@/prisma/client'
import type { GalleryPageImage } from '@/types/stash.types'

/** Photos a gallery page shows at first, and adds with each "Load More". */
export const GALLERY_PAGE_SIZE = 50
/** The search's extra photos: the header's selection tools read them by this key. */
export const GALLERY_SEARCH_FETCHER = 'gallery-search'
/** The most one request lists, whatever the URL asks. */
const GALLERY_MAX_TAKE = 10_000

/**
 * How many photos to list for the URL's `take`: whole pages, at least one.
 *
 * @example
 * galleryTake(100) // → 100
 * galleryTake(-3)  // → 50 (a negative `take` would list from the oldest)
 */
export function galleryTake(asked: number): number {
  const pages = Math.ceil((Number.isFinite(asked) ? asked : 0) / GALLERY_PAGE_SIZE)
  return Math.min(Math.max(pages, 1) * GALLERY_PAGE_SIZE, GALLERY_MAX_TAKE)
}

/** What a tile needs from an item, as the gallery query and search both send it. */
export interface GallerySourceItem {
  id: string
  name: string
  type: string
  category: ItemCategory
  parentId: string | null
  size: bigint | number | string
  createdAt: Date | string | null
  parent?: { name: string } | null
  pins?: { id: string }[]
  file?: { mimeType?: string | null } | null
  image?: { width: number | null; height: number | null } | null
  video?: { width: number | null; height: number | null } | null
  thumbnails: { url?: string | null; width: number | null; height: number | null }[]
}

/**
 * An item as the gallery's tiles read it. `src` is null while the file has no
 * stored thumbnail: the tile then shows its name and makes one on screen.
 */
export function toGalleryImage(item: GallerySourceItem): GalleryPageImage {
  // A legacy placeholder row carries a colour (`#…`) where the URL goes.
  const thumb = item.thumbnails.find((t) => t.url && !t.url.startsWith('#'))
  // The media's own size first: every stored thumbnail is a 512×512 square,
  // so reading it first gave every tile an aspect ratio of 1. With neither,
  // 16:9 at a reasonable display size.
  const width = item.image?.width ?? item.video?.width ?? thumb?.width
  const height = item.image?.height ?? item.video?.height ?? thumb?.height
  const known = !!width && !!height
  return {
    id: item.id,
    src: thumb?.url ?? null,
    // One candidate only: every stage is a fixed-width WebP, and a `w` param
    // added to a signed URL is outside its signature (Tigris: 403).
    srcSet: thumb?.url ?? '',
    sizes: `${thumb?.width ?? (known ? width : 320)}px`,
    alt: item.name,
    width: known ? width : 320,
    height: known ? height : 180,
    name: item.name,
    category: item.category,
    mimeType: item.file?.mimeType ?? null,
    parentId: item.parentId,
    // `size` is a BigInt column, which JSON can't carry.
    bytes: Number(item.size),
    createdAt: new Date(item.createdAt ?? 0).toISOString(),
    pinned: (item.pins?.length ?? 0) > 0,
    folderName: item.parent?.name ?? null,
  }
}
