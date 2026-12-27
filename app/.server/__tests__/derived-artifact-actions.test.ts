import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AI_RESULT_VERSIONS, madeBy, type AiModelUse } from '@/ai/results'
import { prisma } from '@/services/db'
import { findAiBackfillRow, listAiBackfill, recordAiResult } from '@/services/derived-artifact-actions'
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

describe('a page saved twice', () => {
  it('keeps its text once and answers with the passages it has', async () => {
    const itemId = await makeItem()
    const first = await appendSearchPage(ownerId, { itemId, pageNum: 1, text: 'First page' })
    expect(await appendSearchPage(ownerId, { itemId, pageNum: 1, text: 'First page' })).toEqual(first)
    expect(await prisma.searchChunk.count({ where: { itemId } })).toBe(1)
    expect(await prisma.search.findUnique({ where: { itemId }, select: { content: true } })).toEqual({ content: 'First page' })
  })
})

describe('the backfill', () => {
  const DAY = 24 * 60 * 60 * 1000

  async function makeFile(mimeType: string, category: 'image' | 'pdf' | 'text' | 'audio' | 'video', extra: object = {}) {
    const id = uid('Item')
    await prisma.item.create({
      data: {
        id, name: 'old file', type: 'file', category, status: 'normal', ownerId: backfillOwnerId, driveId: backfillDriveId, size: 1000,
        createdAt: new Date(Date.now() - DAY),
        file: { create: { id: uid('File'), mimeType, bucket: 'test', key: id, uploadPath: '' } },
        ...extra,
      },
    })
    return id
  }
  /** Every file the feature still has to do, walked the way the browser does. */
  async function left(featureId: 'caption' | 'ocr' | 'earmark', owner: string = backfillOwnerId) {
    const ids: string[] = []
    for (;;) {
      const row = await findAiBackfillRow(owner, featureId, ids.at(-1))
      if (!row) return ids
      ids.push(row.id)
    }
  }
  const backfillOwnerId = uid('User')
  const backfillDriveId = uid('Drive')
  beforeAll(async () => {
    await prisma.user.create({
      data: { id: backfillOwnerId, name: 'Backfill test', email: `backfill-${backfillOwnerId}@test.local`, emailVerified: true },
    })
    await prisma.drive.create({ data: { id: backfillDriveId, ownerId: backfillOwnerId } })
  })
  afterAll(async () => {
    await wipeTestUsers([backfillOwnerId])
    await prisma.user.deleteMany({ where: { id: backfillOwnerId } })
  })

  it('finds images with no description until they have been captioned', async () => {
    const [a, b] = [await makeFile('image/png', 'image'), await makeFile('image/jpeg', 'image')]
    await makeFile('image/svg+xml', 'image')
    await makeFile('image/png', 'image', { description: 'Written by a person.' })
    await makeFile('image/png', 'image', { createdAt: new Date() })
    await makeFile('image/png', 'image', { status: 'trashed' })
    await makeFile('image/png', 'image', { size: 60 * 1024 * 1024 })
    // The database orders ids by its own collation.
    expect((await left('caption')).sort()).toEqual([a, b].sort())
    expect(await left('caption', strangerId)).toEqual([])
    expect((await listAiBackfill(backfillOwnerId)).caption.sort()).toEqual([a, b].sort())
    expect(await listAiBackfill(strangerId)).toEqual({ caption: [], ocr: [], earmark: [] })

    await saveImageCaption(backfillOwnerId, { itemId: a, caption: 'A white lighthouse.', madeBy: madeBy('caption', [gpu]) })
    // Nothing worth saying: recorded, so it isn't captioned again and again.
    await recordAiResult(backfillOwnerId, { itemId: b, featureId: 'caption', madeBy: madeBy('caption', [gpu]), s3Keys: [] })
    expect(await left('caption')).toEqual([])
  })

  it('finds PDFs with no text for OCR until they have some', async () => {
    const pdf = await makeFile('application/pdf', 'pdf')
    expect(await left('ocr')).toEqual([pdf])
    await appendSearchPage(backfillOwnerId, { itemId: pdf, pageNum: 1, text: 'First page' })
    expect(await left('ocr')).toEqual([])
  })

  it('runs again what an older version made, or a result that was cut short', async () => {
    const song = await makeFile('audio/mpeg', 'audio')
    const artifact = (schemaVersion: number, status: string) =>
      prisma.derivedArtifact.upsert({
        where: { itemId_featureId: { itemId: song, featureId: 'earmark' } },
        create: { id: uid('DerivedArtifact'), itemId: song, featureId: 'earmark', schemaVersion, status },
        update: { schemaVersion, status },
      })
    const current = AI_RESULT_VERSIONS.earmark
    await artifact(current - 1, 'complete')
    expect(await left('earmark')).toContain(song)
    await artifact(current, 'partial')
    expect(await left('earmark')).toContain(song)
    await artifact(current, 'complete')
    expect(await left('earmark')).not.toContain(song)
  })

  it('finds audio and video of any size for sound search until they are indexed', async () => {
    const song = await makeFile('audio/mpeg', 'audio')
    // Far past the 50 MB other features hold in memory: Earmark streams it.
    const film = await makeFile('video/mp4', 'video', { size: 4 * 1024 * 1024 * 1024 })
    await makeFile('audio/wav', 'audio', { size: 0 })
    await makeFile('audio/wav', 'audio', { createdAt: new Date() })
    await makeFile('audio/wav', 'audio', { status: 'trashed' })
    await makeFile('image/png', 'image')
    expect((await left('earmark')).sort()).toEqual([song, film].sort())
    expect((await listAiBackfill(backfillOwnerId)).earmark.sort()).toEqual([song, film].sort())
    expect(await left('earmark', strangerId)).toEqual([])

    await recordAiResult(backfillOwnerId, { itemId: song, featureId: 'earmark', madeBy: madeBy('earmark', [gpu]), s3Keys: [] })
    expect(await left('earmark')).toEqual([film])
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
