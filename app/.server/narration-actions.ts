import { HeadObjectCommand } from '@aws-sdk/client-s3'
import { isNotFound } from '@/services/depth-map-actions'
import { log } from '@/services/log'
import { getPresignedUrl, s3 } from '@/services/s3'
import {
  THUMBNAIL_CACHE_CONTROL,
  THUMBNAIL_URL_EXPIRES_IN_S,
  resolveThumbnailBucket,
  thumbnailSigningDate,
} from '@/services/thumbnail-actions'
import type { StoredNarration } from '@/types/stash.types'
import { narrationAudioKey, narrationFileName, narrationMetaKey } from '@/utils/narration'

// ===================================================== //
// ================= Saved narrations ================== //
// ===================================================== //
//
// Echo's narration of a document: `narration/{itemId}.ogg` (Ogg Opus) and its
// sidecar `narration/{itemId}.json` (`NarrationMeta`), in the bucket holding
// the item's file. Not read from a table, like Parallax's depth maps: the browser writes
// both with presigned PUTs, the JSON last, so the JSON's presence means the
// audio is complete. Permanent delete removes both (`deleteFromTrash`), and
// the orphan sweep keeps them while the item exists (`classifyObject`).

/** A narration PUT stays valid this long: a long document's audio uploads after it is encoded. */
const NARRATION_PUT_EXPIRES_IN_S = 600

/**
 * PUTs for `itemId`'s narration audio and sidecar. Needs write access: a
 * viewer's narration plays in their tab only, so it can't replace the owner's.
 * Sent with no ACL: Tigris would honour an `x-amz-acl` header and publish it.
 *
 * @throws `FORBIDDEN` (403) when `userId` can't write the item, or it doesn't exist.
 * @throws {StashlyError} `ITEM_NOT_FOUND` when the item has no file bucket.
 *
 * @example
 * const { audioUploadUrl, metaUploadUrl } = await presignNarrationUpload(session.user.id, itemId)
 */
export async function presignNarrationUpload(
  userId: string,
  itemId: string
): Promise<{ audioUploadUrl: string; metaUploadUrl: string }> {
  const bucket = await resolveThumbnailBucket(userId, itemId, 'write')
  const [audioUploadUrl, metaUploadUrl] = await Promise.all([
    getPresignedUrl(bucket, 'put', narrationAudioKey(itemId), NARRATION_PUT_EXPIRES_IN_S),
    getPresignedUrl(bucket, 'put', narrationMetaKey(itemId), NARRATION_PUT_EXPIRES_IN_S),
  ])
  return { audioUploadUrl, metaUploadUrl }
}

/**
 * Makes the browser save the response as `name`: a plain ASCII name, then the
 * real one percent-encoded (RFC 6266), since a header can't carry Hebrew.
 */
function attachment(name: string): string {
  const ascii = name.replace(/[^ -~]|["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

/**
 * `itemId`'s saved narration, or null when there is none. One item read plus
 * one `HeadObject` on the sidecar. The sidecar's last-modified time goes into
 * both signed file names, so a narration made again isn't served from the
 * browser's cache. The download link is named after the document (`name`) and
 * isn't cached.
 *
 * An S3 failure other than "not found" is logged and answers null: the page
 * then offers to make one, as it would with none.
 *
 * @throws `FORBIDDEN` (403) when `userId` can't read the item, or it doesn't exist.
 * @throws {StashlyError} `ITEM_NOT_FOUND` when the item has no file bucket.
 */
export async function getStoredNarration(
  userId: string,
  itemId: string,
  name = itemId
): Promise<StoredNarration | null> {
  const bucket = await resolveThumbnailBucket(userId, itemId)
  let lastModified: Date | undefined
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: narrationMetaKey(itemId) }))
    lastModified = head.LastModified
  } catch (error) {
    if (!isNotFound(error)) log.warn('narration head failed', { itemId, error })
    return null
  }
  const version = lastModified?.getTime() ?? 0
  const sign = (key: string, name: string) =>
    getPresignedUrl(bucket, 'get', key, THUMBNAIL_URL_EXPIRES_IN_S, {
      responseContentDisposition: `inline; filename="${name}"`,
      responseCacheControl: THUMBNAIL_CACHE_CONTROL,
      signingDate: thumbnailSigningDate(),
    })
  const [audioUrl, downloadUrl, metaUrl] = await Promise.all([
    sign(narrationAudioKey(itemId), `${itemId}-narration-${version}.ogg`),
    getPresignedUrl(bucket, 'get', narrationAudioKey(itemId), THUMBNAIL_URL_EXPIRES_IN_S, {
      responseContentDisposition: attachment(narrationFileName(name)),
      responseCacheControl: 'no-store',
    }),
    sign(narrationMetaKey(itemId), `${itemId}-narration-${version}.json`),
  ])
  return { audioUrl, downloadUrl, metaUrl }
}
