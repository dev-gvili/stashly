import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HeadObjectCommand } from '@aws-sdk/client-s3'
import { StashlyErrorCode } from '@/utils/api.errors'

/**
 * Echo's saved narration, server side: which bucket and keys it uses, who may
 * write it, and how "no narration" reads. The item lookup and the signer are
 * replaced, as in depth-map-actions.test.ts; their own tests cover them.
 */
const resolveThumbnailBucket = vi.fn()
const getPresignedUrl = vi.fn()

vi.mock('@/services/thumbnail-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/thumbnail-actions')>()),
  resolveThumbnailBucket: (...args: unknown[]) => resolveThumbnailBucket(...args),
}))
vi.mock('@/services/s3', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/s3')>()),
  getPresignedUrl: (...args: unknown[]) => getPresignedUrl(...args),
}))

const { getStoredNarration, presignNarrationUpload } = await import('../narration-actions')
const { s3 } = await import('@/services/s3')

const BUCKET = 'stashly-jane-a1b2c3d4'
const ITEM = 'item_Kj8-_xQ1'

beforeEach(() => {
  resolveThumbnailBucket.mockResolvedValue(BUCKET)
  getPresignedUrl.mockImplementation(async (_b: string, type: string, key: string) => `https://signed/${type}/${key}`)
})

afterEach(() => {
  vi.restoreAllMocks()
  resolveThumbnailBucket.mockReset()
  getPresignedUrl.mockReset()
})

describe('presignNarrationUpload', () => {
  it('signs PUTs for the audio and its sidecar in the bucket of the item’s file, with write access', async () => {
    expect(await presignNarrationUpload('usr_1', ITEM)).toEqual({
      audioUploadUrl: `https://signed/put/narration/${ITEM}.ogg`,
      metaUploadUrl: `https://signed/put/narration/${ITEM}.json`,
    })
    expect(resolveThumbnailBucket).toHaveBeenCalledWith('usr_1', ITEM, 'write')
    expect(getPresignedUrl).toHaveBeenCalledWith(BUCKET, 'put', `narration/${ITEM}.ogg`, 600)
    expect(getPresignedUrl).toHaveBeenCalledWith(BUCKET, 'put', `narration/${ITEM}.json`, 600)
  })

  it('passes a viewer’s refusal through and signs nothing', async () => {
    resolveThumbnailBucket.mockRejectedValue(Object.assign(new Error('no'), { status: 403, code: StashlyErrorCode.FORBIDDEN }))
    await expect(presignNarrationUpload('usr_viewer', ITEM)).rejects.toMatchObject({ status: 403 })
    expect(getPresignedUrl).not.toHaveBeenCalled()
  })
})

describe('getStoredNarration', () => {
  it('checks the sidecar, then signs GETs whose file names carry its version', async () => {
    const sent: unknown[] = []
    vi.spyOn(s3, 'send').mockImplementation(async (command: unknown) => {
      sent.push(command)
      return { LastModified: new Date(1_700_000_000_000) } as never
    })

    expect(await getStoredNarration('usr_1', ITEM, 'דוח (1).md')).toEqual({
      audioUrl: `https://signed/get/narration/${ITEM}.ogg`,
      downloadUrl: `https://signed/get/narration/${ITEM}.ogg`,
      metaUrl: `https://signed/get/narration/${ITEM}.json`,
    })
    expect(resolveThumbnailBucket).toHaveBeenCalledWith('usr_1', ITEM)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toBeInstanceOf(HeadObjectCommand)
    expect((sent[0] as HeadObjectCommand).input).toEqual({ Bucket: BUCKET, Key: `narration/${ITEM}.json` })
    const names = getPresignedUrl.mock.calls.map((c) => c[4].responseContentDisposition)
    expect(names.sort()).toEqual([
      // Saved under the document's name, whatever its script (RFC 6266).
      `attachment; filename="___ (1) (narration).ogg"; filename*=UTF-8''%D7%93%D7%95%D7%97%20%281%29%20%28narration%29.ogg`,
      `inline; filename="${ITEM}-narration-1700000000000.json"`,
      `inline; filename="${ITEM}-narration-1700000000000.ogg"`,
    ])
  })

  it('is null when there is no sidecar, and signs nothing', async () => {
    vi.spyOn(s3, 'send').mockRejectedValue(Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }))
    expect(await getStoredNarration('usr_1', ITEM)).toBeNull()
    expect(getPresignedUrl).not.toHaveBeenCalled()
  })

  it('is null when S3 fails another way', async () => {
    vi.spyOn(s3, 'send').mockRejectedValue(Object.assign(new Error('boom'), { name: 'InternalError', $metadata: { httpStatusCode: 500 } }))
    expect(await getStoredNarration('usr_1', ITEM)).toBeNull()
  })
})
