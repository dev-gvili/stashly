import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/services/db'
import {
  getSensitiveScan,
  getSensitiveScanText,
  saveSensitiveScan,
  type SaveSensitiveScanInput,
} from '@/services/sensitivity-actions'
import {
  appendSearchPage,
  saveImageCaption,
  upsertSearchChunks,
  setSearchChunkVectors,
} from '@/services/search-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { SEARCH_VECTOR_DIM } from '@/utils/search-query'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * Tripwire's stored scans: saved and read with permission checks, replaced
 * rather than stacked, refused when the text changed after it was read, and
 * dropped whenever the item's indexed text changes (decision (a), 2 Dec 2026).
 * Needs a live database (CI provides one).
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) =>
  toObjectId(getPrefixForModel(model))
const FORBIDDEN = { errorCode: 'FORBIDDEN', status: 403 }

let ownerId: string
let strangerId: string
let driveId: string

async function makeItemWithText() {
  const itemId = uid('Item')
  await prisma.item.create({
    data: {
      id: itemId,
      name: 'payslip.pdf',
      type: 'file',
      category: 'unknown',
      status: 'normal',
      ownerId,
      driveId,
      parentId: null,
      size: 0,
    },
  })
  await prisma.searchChunk.create({
    data: {
      id: uid('SearchChunk'),
      itemId,
      ord: 0,
      content: 'ID 039337423, IBAN IL620108000000099999999',
      charStart: 0,
      charEnd: 43,
    },
  })
  return itemId
}

/** A scan of the item's current text, as the browser would submit it. */
async function scanOf(
  itemId: string,
  overrides: Partial<SaveSensitiveScanInput> = {}
): Promise<SaveSensitiveScanInput> {
  const { textVersion } = await getSensitiveScan(ownerId, itemId)
  return {
    itemId,
    status: 'complete',
    chunksScanned: 1,
    detectorsVersion: 1,
    textVersion,
    findings: [
      {
        kind: 'israeli-id',
        severity: 'medium',
        detector: 'checksum',
        charStart: 3,
        charEnd: 12,
      },
      {
        kind: 'iban',
        severity: 'high',
        detector: 'checksum',
        charStart: 19,
        charEnd: 42,
      },
    ],
    ...overrides,
  }
}

beforeAll(async () => {
  ownerId = uid('User')
  await prisma.user.create({
    data: {
      id: ownerId,
      name: 'Scan owner',
      email: `scan-${ownerId}@test.local`,
      emailVerified: true,
    },
  })
  driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId } })
  strangerId = uid('User')
  await prisma.user.create({
    data: {
      id: strangerId,
      name: 'Scan stranger',
      email: `scan-${strangerId}@test.local`,
      emailVerified: true,
    },
  })
})

afterAll(async () => {
  await wipeTestUsers([ownerId, strangerId])
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } })
})

describe('getSensitiveScan', () => {
  it('reports no scan for an item never scanned, with the text version to scan against', async () => {
    const itemId = await makeItemWithText()
    const { scan, textVersion } = await getSensitiveScan(ownerId, itemId)
    expect(scan).toBeNull()
    expect(textVersion).toMatch(/^[0-9a-f]{32}$/)
  })

  it('refuses a user with no access to the item', async () => {
    const itemId = await makeItemWithText()
    await expect(getSensitiveScan(strangerId, itemId)).rejects.toMatchObject(
      FORBIDDEN
    )
  })
})

describe('saveSensitiveScan', () => {
  it('stores the scan and its findings in text order, offsets only', async () => {
    const itemId = await makeItemWithText()
    const saved = await saveSensitiveScan(ownerId, await scanOf(itemId))
    expect(saved.findingCount).toBe(2)

    const { scan } = await getSensitiveScan(ownerId, itemId)
    expect(scan).toMatchObject({
      id: saved.scanId,
      status: 'complete',
      chunksScanned: 1,
      modelRepo: null,
    })
    expect(scan?.findings).toEqual([
      {
        kind: 'israeli-id',
        severity: 'medium',
        detector: 'checksum',
        confidence: null,
        pageNum: null,
        charStart: 3,
        charEnd: 12,
      },
      {
        kind: 'iban',
        severity: 'high',
        detector: 'checksum',
        confidence: null,
        pageNum: null,
        charStart: 19,
        charEnd: 42,
      },
    ])
  })

  it('records the pinned model behind model findings', async () => {
    const itemId = await makeItemWithText()
    const model = {
      repo: 'knowledgator/gliner-pii-edge-v1.0',
      revision: 'a'.repeat(40),
      file: 'onnx/model.onnx',
    }
    await saveSensitiveScan(
      ownerId,
      await scanOf(itemId, {
        model,
        findings: [
          {
            kind: 'name',
            severity: 'medium',
            detector: 'model',
            confidence: 0.92,
            charStart: 0,
            charEnd: 2,
          },
        ],
      })
    )
    const { scan } = await getSensitiveScan(ownerId, itemId)
    expect(scan).toMatchObject({
      modelRepo: model.repo,
      modelRevision: model.revision,
      modelFile: model.file,
    })
    expect(scan?.findings[0]).toMatchObject({
      detector: 'model',
      confidence: 0.92,
    })
  })

  it('stores a clean scan, so "nothing found" differs from "not scanned"', async () => {
    const itemId = await makeItemWithText()
    await saveSensitiveScan(ownerId, await scanOf(itemId, { findings: [] }))
    const { scan } = await getSensitiveScan(ownerId, itemId)
    expect(scan).not.toBeNull()
    expect(scan?.findings).toEqual([])
  })

  it('replaces the earlier scan instead of adding to it', async () => {
    const itemId = await makeItemWithText()
    await saveSensitiveScan(ownerId, await scanOf(itemId))
    const second = await saveSensitiveScan(
      ownerId,
      await scanOf(itemId, { findings: [] })
    )
    expect(await prisma.sensitiveScan.count({ where: { itemId } })).toBe(1)
    expect((await getSensitiveScan(ownerId, itemId)).scan?.id).toBe(
      second.scanId
    )
    expect(
      await prisma.sensitiveFinding.count({ where: { scan: { itemId } } })
    ).toBe(0)
  })

  it('accepts a scan whose chunks got their vectors meanwhile: embedding is not a text change', async () => {
    const itemId = await makeItemWithText()
    const scan = await scanOf(itemId)
    const chunk = await prisma.searchChunk.findFirstOrThrow({
      where: { itemId },
      select: { id: true },
    })
    await setSearchChunkVectors(ownerId, [
      {
        chunkId: chunk.id,
        vector: Array.from({ length: SEARCH_VECTOR_DIM }, () => 0.1),
      },
    ])
    await expect(saveSensitiveScan(ownerId, scan)).resolves.toMatchObject({
      findingCount: 2,
    })
  })

  it('refuses a scan of text that changed after it was read: 409, nothing stored', async () => {
    const itemId = await makeItemWithText()
    const stale = await scanOf(itemId)
    await upsertSearchChunks(itemId, [
      { content: 'new text', charStart: 0, charEnd: 8, pageNum: null },
    ])
    await expect(saveSensitiveScan(ownerId, stale)).rejects.toMatchObject({
      errorCode: 'CONFLICT',
      status: 409,
    })
    expect((await getSensitiveScan(ownerId, itemId)).scan).toBeNull()
  })

  it('refuses a finding that ends before it starts', async () => {
    const itemId = await makeItemWithText()
    const bad = await scanOf(itemId, {
      findings: [
        {
          kind: 'iban',
          severity: 'high',
          detector: 'checksum',
          charStart: 10,
          charEnd: 10,
        },
      ],
    })
    await expect(saveSensitiveScan(ownerId, bad)).rejects.toMatchObject({
      errorCode: 'INVALID_INPUT',
      status: 400,
    })
  })

  it('refuses a user without write access', async () => {
    const itemId = await makeItemWithText()
    await expect(
      saveSensitiveScan(strangerId, await scanOf(itemId))
    ).rejects.toMatchObject(FORBIDDEN)
    expect(await prisma.sensitiveScan.count({ where: { itemId } })).toBe(0)
  })
})

describe('a change to the indexed text drops the scan', () => {
  it('when the chunks are replaced (re-index)', async () => {
    const itemId = await makeItemWithText()
    await saveSensitiveScan(ownerId, await scanOf(itemId))
    await upsertSearchChunks(itemId, [
      { content: 'rewritten', charStart: 0, charEnd: 9, pageNum: null },
    ])
    expect((await getSensitiveScan(ownerId, itemId)).scan).toBeNull()
    expect(
      await prisma.sensitiveFinding.count({ where: { scan: { itemId } } })
    ).toBe(0)
  })

  it('when an OCR page is appended', async () => {
    const itemId = await makeItemWithText()
    await saveSensitiveScan(ownerId, await scanOf(itemId))
    await appendSearchPage(ownerId, {
      itemId,
      pageNum: 2,
      text: 'A second page with more text.',
    })
    expect((await getSensitiveScan(ownerId, itemId)).scan).toBeNull()
  })

  it('when an image caption is indexed', async () => {
    const itemId = await makeItemWithText()
    await saveSensitiveScan(ownerId, await scanOf(itemId))
    const caption = await saveImageCaption(ownerId, {
      itemId,
      caption: 'A scanned payslip on a wooden desk.',
    })
    expect(caption.saved).toBe(true)
    expect((await getSensitiveScan(ownerId, itemId)).scan).toBeNull()
  })

  it('is removed with the item', async () => {
    const itemId = await makeItemWithText()
    await saveSensitiveScan(ownerId, await scanOf(itemId))
    await prisma.searchChunk.deleteMany({ where: { itemId } })
    await prisma.item.delete({ where: { id: itemId } })
    expect(await prisma.sensitiveScan.count({ where: { itemId } })).toBe(0)
  })
})

describe('getSensitiveScanText', () => {
  it("returns the item's chunks in order with the text version a save needs", async () => {
    const itemId = await makeItemWithText()
    await prisma.searchChunk.create({
      data: {
        id: uid('SearchChunk'),
        itemId,
        ord: 1,
        content: 'second chunk',
        pageNum: 2,
        charStart: 43,
        charEnd: 55,
      },
    })
    const text = await getSensitiveScanText(ownerId, itemId)
    expect(text.truncated).toBe(false)
    expect(
      text.chunks.map((c) => [c.ord, c.content, c.pageNum, c.charStart])
    ).toEqual([
      [0, 'ID 039337423, IBAN IL620108000000099999999', null, 0],
      [1, 'second chunk', 2, 43],
    ])
    expect(text.textVersion).toBe(
      (await getSensitiveScan(ownerId, itemId)).textVersion
    )
    // The version it hands out is accepted by a save.
    await expect(
      saveSensitiveScan(ownerId, {
        ...(await scanOf(itemId)),
        textVersion: text.textVersion,
      })
    ).resolves.toMatchObject({ findingCount: 2 })
  })

  it('says when the text was cut at the chunk limit', async () => {
    const itemId = await makeItemWithText()
    await prisma.searchChunk.create({
      data: {
        id: uid('SearchChunk'),
        itemId,
        ord: 1,
        content: 'more',
        charStart: 43,
        charEnd: 47,
      },
    })
    const text = await getSensitiveScanText(ownerId, itemId, { maxChunks: 1 })
    expect(text.truncated).toBe(true)
    expect(text.chunks).toHaveLength(1)
  })

  it('refuses a user with no access to the item', async () => {
    const itemId = await makeItemWithText()
    await expect(
      getSensitiveScanText(strangerId, itemId)
    ).rejects.toMatchObject(FORBIDDEN)
  })
})
