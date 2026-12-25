/**
 * Makes sure the E2E user has a real S3 bucket before any test runs.
 *
 * The user used to be seeded with a hardcoded bucket name that no longer
 * existed, so every upload failed at `createMultipartUpload` with NoSuchBucket
 * and every upload test timed out waiting for a thumbnail, which read as a
 * pipeline bug. Real users get their bucket from onboarding; the seeded E2E
 * user never goes through it, so this does the same step onboarding does
 * (`createUserBucket`: a private bucket plus the CORS policy browser PUTs
 * need), once, and stores the name on the user row. Later runs find it with a
 * `HeadBucket` and create nothing.
 */
import {
  AbortMultipartUploadCommand,
  DeleteBucketCommand,
  HeadBucketCommand,
  ListMultipartUploadsCommand,
} from '@aws-sdk/client-s3'
import type { PrismaClient } from '../../app/prisma/client'

/** The `User.bucket` column's default, shared by every user without one. */
export const PLACEHOLDER_BUCKET = 'default-bucket'
const DELETE_ATTEMPTS = 5
const DELETE_RETRY_MS = 3_000

/**
 * Whether the bucket exists. Only a 404 says it doesn't. Any other failure
 * throws: a 403 from a key rotated mid-run was once read as "already gone", and
 * two buckets were left behind without a word (run 43670405259).
 */
export async function bucketExists(bucket: string): Promise<boolean> {
  // Imported here, not at the top: the S3 client reads its credentials from
  // the environment when the module loads, after dotenv has run.
  const { s3 } = await import('../../app/.server/s3')
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }))
    return true
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    if (status === 404) return false
    throw error
  }
}

/** Aborts the uploads a stopped test left half-way; an object listing doesn't show their parts. */
async function abortUploads(bucket: string) {
  const { s3 } = await import('../../app/.server/s3')
  const { Uploads = [] } = await s3.send(new ListMultipartUploadsCommand({ Bucket: bucket }))
  for (const upload of Uploads)
    await s3.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: upload.Key, UploadId: upload.UploadId }))
}

/**
 * Empties and deletes a test bucket, trying up to `DELETE_ATTEMPTS` times, and
 * answers whether it is gone. Tigris can answer `BucketNotEmpty` just after the
 * last object was deleted: the first CI run (`85f85b9`) failed that way, and
 * the same bucket listed 0 objects, 0 multipart uploads and 0 versions
 * minutes later. Each attempt empties the bucket again, then deletes it.
 * The delete is sent here rather than through `deleteBucket`, which logs every
 * failure at error level: an expected `BucketNotEmpty` that the next attempt
 * clears printed `[error] S3 bucket delete failed` in green CI runs.
 */
export async function deleteTestBucket(bucket: string): Promise<boolean> {
  const { s3, emptyBucket } = await import('../../app/.server/s3')
  for (let attempt = 1; ; attempt++) {
    try {
      if (!(await bucketExists(bucket))) return true
      await abortUploads(bucket)
      await emptyBucket(bucket)
      await s3.send(new DeleteBucketCommand({ Bucket: bucket }))
      console.log(`[E2E] deleted bucket ${bucket} (attempt ${attempt})`)
      return true
    } catch (error) {
      if (attempt === DELETE_ATTEMPTS) {
        console.warn(`[E2E] could not delete bucket ${bucket}`, error)
        return false
      }
      await new Promise((resolve) => setTimeout(resolve, DELETE_RETRY_MS))
    }
  }
}

/**
 * Returns the E2E user's bucket, creating it on the first run.
 *
 * @throws When the bucket can't be created, with the reason, so setup fails
 *   once and clearly instead of as one timeout per upload test.
 */
export async function ensureE2eBucket(
  prisma: PrismaClient,
  userId: string
): Promise<string> {
  const { createUserBucket } = await import('../../app/.server/s3')

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } })
  // Not asked about the placeholder: it is someone else's bucket and answers 403.
  if (user.bucket !== PLACEHOLDER_BUCKET && (await bucketExists(user.bucket))) return user.bucket

  const bucket = await createUserBucket(user)
  await prisma.user.update({ where: { id: userId }, data: { bucket } })
  console.log(`[E2E] created bucket ${bucket} for the E2E user (was ${user.bucket})`)
  return bucket
}
