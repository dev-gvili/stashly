/**
 * What the orphan sweep (scripts/sweep-s3-orphans.ts) does with one stored
 * object. Pure, so the rules are testable without S3 or a database.
 *
 * - `referenced` — a `File` row points at the key, or it is the thumbnail or
 *   saved depth map of an item that still exists. Kept.
 * - `too-young` — unreferenced, but newer than the age floor. Kept: an upload
 *   puts its bytes in S3 *before* the `Item`/`File` rows exist, so a fresh
 *   object with no row is usually an upload in flight, not an orphan.
 * - `orphan-file` / `orphan-thumbnail` / `orphan-depth-map` — unreferenced and
 *   older than the floor. Deleted by `--apply`.
 */
export type ObjectVerdict =
  | 'referenced'
  | 'too-young'
  | 'orphan-file'
  | 'orphan-thumbnail'
  | 'orphan-depth-map'

export interface StoredObject {
  key: string
  lastModified: Date
}

export interface References {
  /** Every `File.key` in the bucket. */
  fileKeys: ReadonlySet<string>
  /** Ids of items that still exist, for `thumbnails/{itemId}.webp` and `depth/{itemId}.png` keys. */
  liveItemIds: ReadonlySet<string>
}

import { depthMapItemId } from './depth-map'

const THUMBNAIL_KEY = /^thumbnails\/(.+)\.webp$/

/** The item id a thumbnail key belongs to, or null for any other key. */
export function thumbnailItemId(key: string): string | null {
  return THUMBNAIL_KEY.exec(key)?.[1] ?? null
}

/**
 * The item id of an object that lives and dies with its item (a thumbnail or a
 * saved depth map, neither recorded by key in a row), or null for any other key.
 */
export function itemScopedId(key: string): string | null {
  return thumbnailItemId(key) ?? depthMapItemId(key)
}

export function classifyObject(
  object: StoredObject,
  refs: References,
  now: Date,
  minAgeMs: number
): ObjectVerdict {
  const itemId = itemScopedId(object.key)
  const referenced = itemId ? refs.liveItemIds.has(itemId) : refs.fileKeys.has(object.key)
  if (referenced) return 'referenced'
  if (now.getTime() - object.lastModified.getTime() < minAgeMs) return 'too-young'
  if (!itemId) return 'orphan-file'
  return thumbnailItemId(object.key) ? 'orphan-thumbnail' : 'orphan-depth-map'
}
