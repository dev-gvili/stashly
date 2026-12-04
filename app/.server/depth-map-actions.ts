import { HeadObjectCommand } from '@aws-sdk/client-s3'
import { log } from '@/services/log'
import { getPresignedUrl, s3 } from '@/services/s3'
import {
  THUMBNAIL_CACHE_CONTROL,
  THUMBNAIL_URL_EXPIRES_IN_S,
  resolveThumbnailBucket,
  thumbnailSigningDate,
} from '@/services/thumbnail-actions'
import type { StoredDepthMap } from '@/types/stash.types'
import { depthMapKey } from '@/utils/depth-map'

// ===================================================== //
// ================= Saved depth maps ================== //
// ===================================================== //
//
// The Parallax feature's depth map (an 8-bit grey PNG, nearest = white) is
// saved as `depth/{itemId}.png` in the bucket holding the item's file. No
// table records it: the key is derived from the item id, and whether a map
// exists is one `HeadObject`. Permanent delete removes it with the item
// (`deleteFromTrash`), and the orphan sweep keeps it while the item exists
// (`classifyObject`).

/**
 * A 5-minute PUT for `itemId`'s depth map. Needs write access: a viewer's map
 * stays in their tab, so it can't replace the owner's.
 *
 * Sent with no ACL, like thumbnails: Tigris would honour an `x-amz-acl` header
 * and publish the object.
 *
 * @throws `FORBIDDEN` (403) when `userId` can't write the item, or it doesn't exist.
 * @throws {StashlyError} `ITEM_NOT_FOUND` when the item has no file bucket.
 *
 * @example
 * const { uploadUrl } = await presignDepthMapUpload(session.user.id, itemId)
 */
export async function presignDepthMapUpload(
  userId: string,
  itemId: string
): Promise<{ uploadUrl: string }> {
  const bucket = await resolveThumbnailBucket(userId, itemId, 'write')
  return { uploadUrl: await getPresignedUrl(bucket, 'put', depthMapKey(itemId), 300) }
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
