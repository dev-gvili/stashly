import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { StashlyErrorCode } from '@/utils/api.errors'

/**
 * The saved depth map's server side: which bucket and key it uses, who may
 * write it, and how "no map" reads. The item lookup (`resolveThumbnailBucket`)
 * and the signer are replaced; their own tests cover them.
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

const { getStoredDepthMap, isNotFound, presignDepthMapUpload } = await import('../depth-map-actions')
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

describe('presignDepthMapUpload', () => {
  it('signs a PUT for depth/{itemId}.png in the bucket of the item’s file, with write access', async () => {
    expect(await presignDepthMapUpload('usr_1', ITEM)).toEqual({ uploadUrl: `https://signed/put/depth/${ITEM}.png` })
    expect(resolveThumbnailBucket).toHaveBeenCalledWith('usr_1', ITEM, 'write')
    expect(getPresignedUrl).toHaveBeenCalledWith(BUCKET, 'put', `depth/${ITEM}.png`, 300)
  })

  it('passes a refusal through and signs nothing', async () => {
    resolveThumbnailBucket.mockRejectedValue(Object.assign(new Error('no'), { status: 403, code: StashlyErrorCode.FORBIDDEN }))
    await expect(presignDepthMapUpload('usr_viewer', ITEM)).rejects.toMatchObject({ status: 403 })
    expect(getPresignedUrl).not.toHaveBeenCalled()
  })
})

describe('getStoredDepthMap', () => {
  it('signs a GET whose file name carries the object’s version', async () => {
    const sent: unknown[] = []
    vi.spyOn(s3, 'send').mockImplementation(async (command: unknown) => {
      sent.push(command)
      return { LastModified: new Date(1_700_000_000_000) } as never
    })

    expect(await getStoredDepthMap('usr_1', ITEM)).toEqual({ url: `https://signed/get/depth/${ITEM}.png` })
    expect(resolveThumbnailBucket).toHaveBeenCalledWith('usr_1', ITEM)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toBeInstanceOf(HeadObjectCommand)
    expect((sent[0] as HeadObjectCommand).input).toEqual({ Bucket: BUCKET, Key: `depth/${ITEM}.png` })
    const options = getPresignedUrl.mock.calls[0][4]
    expect(options.responseContentDisposition).toBe(`inline; filename="${ITEM}-depth-1700000000000.png"`)
  })

  it('is null when there is no map, and signs nothing', async () => {
    vi.spyOn(s3, 'send').mockRejectedValue(Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }))
    expect(await getStoredDepthMap('usr_1', ITEM)).toBeNull()
    expect(getPresignedUrl).not.toHaveBeenCalled()
  })

  it('is null when S3 fails another way', async () => {
    vi.spyOn(s3, 'send').mockRejectedValue(Object.assign(new Error('boom'), { name: 'InternalError', $metadata: { httpStatusCode: 500 } }))
    expect(await getStoredDepthMap('usr_1', ITEM)).toBeNull()
  })

  it('never writes anything', async () => {
    const send = vi.spyOn(s3, 'send').mockResolvedValue({ LastModified: new Date() } as never)
    await getStoredDepthMap('usr_1', ITEM)
    expect(send.mock.calls.some(([c]) => c instanceof PutObjectCommand)).toBe(false)
  })
})

describe('isNotFound', () => {
  it('recognises the SDK’s not-found answers only', () => {
    expect(isNotFound({ name: 'NotFound' })).toBe(true)
    expect(isNotFound({ name: 'NoSuchKey' })).toBe(true)
    expect(isNotFound({ name: 'Unknown', $metadata: { httpStatusCode: 404 } })).toBe(true)
    expect(isNotFound({ name: 'AccessDenied', $metadata: { httpStatusCode: 403 } })).toBe(false)
    expect(isNotFound(null)).toBe(false)
  })
})
