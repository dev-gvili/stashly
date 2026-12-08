import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { madeBy, type AiModelUse } from '@/ai/results'
import { prisma } from '@/services/db'
import { recordAiResult } from '@/services/derived-artifact-actions'
import { appendSearchPage, saveImageCaption, upsertSearchChunks } from '@/services/search-actions'
import { getSensitiveScan, saveSensitiveScan } from '@/services/sensitivity-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * Every saved AI result leaves one `DerivedArtifact` row naming the model files
 * behind it, and the row goes when the result does. Needs a live database.
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const gpu: AiModelUse = { repo: 'owner/model', revision: 'a'.repeat(40), file: 'onnx/model.onnx', dtype: 'fp32', backend: 'webgpu' }
const tesseract: AiModelUse = { repo: '@tesseract.js-data/heb', revision: null, file: 'heb.traineddata.gz', dtype: null, backend: 'wasm' }

let ownerId: string
let strangerId: string
let driveId: string

async function makeItem() {
  const id = uid('Item')
  await prisma.item.create({
    data: { id, name: 'scan.pdf', type: 'file', category: 'unknown', status: 'normal', ownerId, driveId, size: 0 },
  })
  return id
}

const rows = (itemId: string) =>
  prisma.derivedArtifact.findMany({
    where: { itemId },
    orderBy: { featureId: 'asc' },
    select: { featureId: true, status: true, schemaVersion: true, models: true, s3Keys: true },
  })

async function scan(itemId: string, model?: Omit<AiModelUse, 'revision' | 'dtype'> & { revision: string; dtype: 'fp32' }) {
  const { textVersion } = await getSensitiveScan(ownerId, itemId)
  await saveSensitiveScan(ownerId, { itemId, status: 'complete', chunksScanned: 1, detectorsVersion: 2, model, textVersion, findings: [] })
}

beforeAll(async () => {
  ;[ownerId, strangerId] = [uid('User'), uid('User')]
  await prisma.user.createMany({
    data: [ownerId, strangerId].map((id) => ({ id, name: 'Artifact test', email: `artifact-${id}@test.local`, emailVerified: true })),
  })
  driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId } })
})

afterAll(async () => {
  await wipeTestUsers([ownerId, strangerId])
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } })
})

describe('captions', () => {
  it('record the model files with the caption', async () => {
    const itemId = await makeItem()
    await saveImageCaption(ownerId, { itemId, caption: 'A white lighthouse.', madeBy: madeBy('caption', [gpu]) })
    expect(await rows(itemId)).toEqual([{ featureId: 'caption', status: 'complete', schemaVersion: 1, models: [gpu], s3Keys: [] }])
  })

  it('leave the models null when the save did not name them', async () => {
    const itemId = await makeItem()
    await saveImageCaption(ownerId, { itemId, caption: 'A white lighthouse.' })
    expect(await rows(itemId)).toMatchObject([{ featureId: 'caption', models: null }])
  })

  it('record nothing when the item keeps the description it had', async () => {
    const itemId = await makeItem()
    await prisma.item.update({ where: { id: itemId }, data: { description: 'Written by a person.' } })
    await saveImageCaption(ownerId, { itemId, caption: 'A white lighthouse.', madeBy: madeBy('caption', [gpu]) })
    expect(await rows(itemId)).toEqual([])
  })
})

describe('OCR', () => {
  it('is partial from the first page and complete once the run says so', async () => {
    const itemId = await makeItem()
    await appendSearchPage(ownerId, { itemId, pageNum: 1, text: 'First page', madeBy: madeBy('ocr', [gpu]) })
    expect(await rows(itemId)).toMatchObject([{ featureId: 'ocr', status: 'partial', models: [gpu] }])
    await appendSearchPage(ownerId, { itemId, pageNum: 2, text: 'עמוד שני', madeBy: madeBy('ocr', [gpu, tesseract]) })
    await recordAiResult(ownerId, { itemId, featureId: 'ocr', madeBy: madeBy('ocr', [gpu, tesseract]), s3Keys: [] })
    expect(await rows(itemId)).toEqual([
      { featureId: 'ocr', status: 'complete', schemaVersion: 1, models: [gpu, tesseract], s3Keys: [] },
    ])
  })

  it('loses its row when the pages are replaced by other text', async () => {
    const itemId = await makeItem()
    await appendSearchPage(ownerId, { itemId, pageNum: 1, text: 'First page' })
    await upsertSearchChunks(itemId, [{ content: 'A text layer', charStart: 0, charEnd: 12, pageNum: null }])
    expect(await rows(itemId)).toEqual([])
  })
})

describe('Tripwire', () => {
  const model = { ...gpu, revision: 'a'.repeat(40), dtype: 'fp32' as const }

  it('records the model, or that none ran, under its detectors version', async () => {
    const itemId = await makeItem()
    await scan(itemId)
    expect(await rows(itemId)).toMatchObject([{ featureId: 'tripwire', schemaVersion: 2, models: [] }])
    await scan(itemId, model)
    expect(await rows(itemId)).toMatchObject([{ featureId: 'tripwire', status: 'complete', models: [gpu] }])
  })

  it('loses its row with its scan, whichever way the text changes', async () => {
    const changes = [
      (itemId: string) => appendSearchPage(ownerId, { itemId, pageNum: 1, text: 'More text' }),
      (itemId: string) => saveImageCaption(ownerId, { itemId, caption: 'A caption.' }),
      (itemId: string) => upsertSearchChunks(itemId, [{ content: 'New', charStart: 0, charEnd: 3, pageNum: null }]),
    ]
    for (const change of changes) {
      const itemId = await makeItem()
      await scan(itemId, model)
      await change(itemId)
      expect((await getSensitiveScan(ownerId, itemId)).scan).toBeNull()
      expect((await rows(itemId)).map((row) => row.featureId)).not.toContain('tripwire')
    }
  })
})

describe('recordAiResult', () => {
  it('keeps the objects a result saved, and replaces the row on a new run', async () => {
    const itemId = await makeItem()
    const record = (s3Keys: string[]) => recordAiResult(ownerId, { itemId, featureId: 'parallax', madeBy: madeBy('parallax', [gpu]), s3Keys })
    await record([`depth/${itemId}.png`])
    await record([`depth/${itemId}.png`, `depth/${itemId}.webp`])
    expect(await rows(itemId)).toMatchObject([{ featureId: 'parallax', s3Keys: [`depth/${itemId}.png`, `depth/${itemId}.webp`] }])
  })

  it("refuses another item's objects, or another feature's", async () => {
    const itemId = await makeItem()
    for (const key of ['depth/item_other.png', `narration/${itemId}.ogg`]) {
      await expect(
        recordAiResult(ownerId, { itemId, featureId: 'parallax', madeBy: madeBy('parallax', [gpu]), s3Keys: [key] })
      ).rejects.toMatchObject({ errorCode: 'INVALID_INPUT' })
    }
    expect(await rows(itemId)).toEqual([])
  })

  it('refuses a user without write access', async () => {
    const itemId = await makeItem()
    await expect(
      recordAiResult(strangerId, { itemId, featureId: 'echo', madeBy: madeBy('echo', [gpu]), s3Keys: [] })
    ).rejects.toMatchObject({ errorCode: 'FORBIDDEN', status: 403 })
    expect(await rows(itemId)).toEqual([])
  })
})
