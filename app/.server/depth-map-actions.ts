import { HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { prisma } from '@/services/db'
import { log } from '@/services/log'
import { accessibleItemIds } from '@/services/permission-actions'
import { getPresignedUrl, s3 } from '@/services/s3'
import {
  THUMBNAIL_CACHE_CONTROL,
  THUMBNAIL_URL_EXPIRES_IN_S,
  resolveThumbnailBucket,
  thumbnailSigningDate,
} from '@/services/thumbnail-actions'
import type { GalleryDepthMaps, StoredDepthMap } from '@/types/stash.types'
import { depthColorKey, depthMapKey, parseDepthKey } from '@/utils/depth-map'

// ===================================================== //
// ================= Saved depth maps ================== //
// ===================================================== //
//
// The Parallax feature's depth map (an 8-bit grey PNG, nearest = white) is
// saved as `depth/{itemId}.png` in the bucket holding the item's file, with a
// colour copy of the whole photo as `depth/{itemId}.webp` for the gallery's
// sway. Nothing reads them from a table (their
// `DerivedArtifact` row only says what made them): the keys are derived from the item id, whether
// one item has a map is one `HeadObject`, and the gallery lists the `depth/`
// prefix once per bucket. Permanent delete removes it with the item
// (`deleteFromTrash`), and the orphan sweep keeps it while the item exists
// (`classifyObject`).

/**
 * 5-minute PUTs for `itemId`'s depth map and its colour copy. Needs write
 * access: a viewer's map stays in their tab, so it can't replace the owner's.
 *
 * Sent with no ACL, like thumbnails: Tigris would honour an `x-amz-acl` header
 * and publish the object.
 *
 * @throws `FORBIDDEN` (403) when `userId` can't write the item, or it doesn't exist.
 * @throws {StashlyError} `ITEM_NOT_FOUND` when the item has no file bucket.
 *
 * @example
 * const { uploadUrl, colorUploadUrl } = await presignDepthMapUpload(session.user.id, itemId)
 */
export async function presignDepthMapUpload(
  userId: string,
  itemId: string
): Promise<{ uploadUrl: string; colorUploadUrl: string }> {
  const bucket = await resolveThumbnailBucket(userId, itemId, 'write')
  const [uploadUrl, colorUploadUrl] = await Promise.all([
    getPresignedUrl(bucket, 'put', depthMapKey(itemId), 300),
    getPresignedUrl(bucket, 'put', depthColorKey(itemId), 300),
  ])
  return { uploadUrl, colorUploadUrl }
}

/**
 * `itemId`'s saved depth map, or null when there is none. One item read (the
 * access check and the bucket together) plus one `HeadObject`.
 *
 * The object's last-modified time goes into the signed file name, so a map
 * made again gets a new URL instead of the browser's cached copy of the old one
 * (a param added outside the signature would 403).
 *
 * An S3 failure other than "not found" is logged and answers null: the page
 * then shows the plain image, as it would with no map.
 *
 * @throws `FORBIDDEN` (403) when `userId` can't read the item, or it doesn't exist.
 * @throws {StashlyError} `ITEM_NOT_FOUND` when the item has no file bucket.
 *
 * @example
 * const depthMap = getStoredDepthMap(session.user.id, fileId) // unawaited, streamed
 */
export async function getStoredDepthMap(
  userId: string,
  itemId: string
): Promise<StoredDepthMap | null> {
  const bucket = await resolveThumbnailBucket(userId, itemId)
  const key = depthMapKey(itemId)

  let lastModified: Date | undefined
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    lastModified = head.LastModified
  } catch (error) {
    if (!isNotFound(error)) log.warn('depth map head failed', { itemId, error })
    return null
  }

  const version = lastModified?.getTime() ?? 0
  const url = await getPresignedUrl(bucket, 'get', key, THUMBNAIL_URL_EXPIRES_IN_S, {
    responseContentDisposition: `inline; filename="${itemId}-depth-${version}.png"`,
    responseCacheControl: THUMBNAIL_CACHE_CONTROL,
    signingDate: thumbnailSigningDate(),
  })
  return { url }
}

/** True for the SDK's "no such object" answers (`NotFound` from HeadObject, or a bare 404). */
export function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const { name, $metadata } = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } }
  return name === 'NotFound' || name === 'NoSuchKey' || $metadata?.httpStatusCode === 404
}

/** A `depth/` listing stops after this many pages (1,000 keys each), so one bucket can't stall a page load. */
export const DEPTH_LIST_MAX_PAGES = 10

/**
 * The saved depth maps of `itemIds`, for the gallery's sway: a signed GET for
 * each map and its colour copy, keyed by item id. Items without both objects
 * are left out.
 *
 * One item read (read access, through `accessibleItemIds`, and the file's
 * bucket) plus one `ListObjectsV2` walk of the `depth/` prefix per bucket,
 * at most `DEPTH_LIST_MAX_PAGES` pages. Each object's last-modified time goes
 * into its signed file name, so a map made again isn't served from the cache.
 *
 * An S3 failure for a bucket is logged and leaves that bucket's items out:
 * their tiles then show the plain thumbnail.
 *
 * @example
 * const depthMaps = getGalleryDepthMaps(session.user.id, ids) // unawaited, streamed
 */
export async function getGalleryDepthMaps(
  userId: string,
  itemIds: string[]
): Promise<GalleryDepthMaps> {
  if (itemIds.length === 0) return {}
  const items = await prisma.item.findMany({
    where: { id: { in: await accessibleItemIds(userId, itemIds, 'read') } },
    select: { id: true, file: { select: { bucket: true } } },
  })
  const byBucket = new Map<string, Set<string>>()
  for (const item of items) {
    const bucket = item.file?.bucket
    if (!bucket) continue
    byBucket.set(bucket, (byBucket.get(bucket) ?? new Set()).add(item.id))
  }

  const signingDate = thumbnailSigningDate()
  const sign = (bucket: string, key: string, name: string) =>
    getPresignedUrl(bucket, 'get', key, THUMBNAIL_URL_EXPIRES_IN_S, {
      responseContentDisposition: `inline; filename="${name}"`,
      responseCacheControl: THUMBNAIL_CACHE_CONTROL,
      signingDate,
    })

  const result: GalleryDepthMaps = {}
  await Promise.all(
    [...byBucket].map(async ([bucket, wanted]) => {
      let found: Map<string, { map?: number; color?: number }>
      try {
        found = await listDepthObjects(bucket, wanted)
      } catch (error) {
        log.warn('depth map listing failed', { error, items: wanted.size })
        return
      }
      for (const [itemId, versions] of found) {
        if (versions.map === undefined || versions.color === undefined) continue
        const [depth, color] = await Promise.all([
          sign(bucket, depthMapKey(itemId), `${itemId}-depth-${versions.map}.png`),
          sign(bucket, depthColorKey(itemId), `${itemId}-depth-${versions.color}.webp`),
        ])
        result[itemId] = { depth, color }
      }
    })
  )
  return result
}

/** The `depth/` objects of `wanted` items in one bucket, with each one's last-modified time (ms). */
async function listDepthObjects(
  bucket: string,
  wanted: ReadonlySet<string>
): Promise<Map<string, { map?: number; color?: number }>> {
  const found = new Map<string, { map?: number; color?: number }>()
  let token: string | undefined
  for (let page = 0; page < DEPTH_LIST_MAX_PAGES; page++) {
    const res = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: 'depth/', ContinuationToken: token })
    )
    for (const object of res.Contents ?? []) {
      const parsed = object.Key ? parseDepthKey(object.Key) : null
      if (!parsed || !wanted.has(parsed.itemId)) continue
      const entry = found.get(parsed.itemId) ?? {}
      entry[parsed.kind] = object.LastModified?.getTime() ?? 0
      found.set(parsed.itemId, entry)
    }
    if (!res.IsTruncated || !res.NextContinuationToken) break
    token = res.NextContinuationToken
  }
  return found
}
