/**
 * One Space's text, end to end but for the browser: real Hebrew and English
 * passages with the vectors EmbeddingGemma 2 made of them
 * (`fixtures/space-text.json`, licence beside it), stored and searched in a
 * live database.
 */
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { drainSpaceText } from '@/ai/space-backfill'
import { prisma } from '@/services/db'
import { searchItemsHybrid, upsertSearchChunks, upsertSearchContent } from '@/services/search-actions'
import { findPendingSpaceText, isSpaceTextReady, saveSpaceVectors } from '@/services/space-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { SPACE_TEXT_MODEL_ID } from '@/utils/space'
import { wipeTestUsers } from './helpers/wipe-test-users'

type Language = 'he' | 'en'
interface Fixture {
  model: string
  he: { text: string; vector: string }[]
  en: { text: string; vector: string }[]
  queries: { text: string; finds: [Language, number]; vector: string }[]
}
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/space-text.json', import.meta.url), 'utf8')
) as Fixture

const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const decode = (base64: string) => {
  const { buffer, byteOffset, length } = Buffer.from(base64, 'base64')
  return Array.from(new Float32Array(buffer.slice(byteOffset, byteOffset + length)))
}
const vectorOf = new Map([...fixture.he, ...fixture.en].map(({ text, vector }) => [text, decode(vector)]))

let ownerId: string
let driveId: string
let strangerId: string
const others: string[] = []
const ids: Record<Language, string[]> = { he: [], en: [] }

async function makeUser() {
  const id = uid('User')
  await prisma.user.create({
    data: { id, name: 'Space text', email: `space-text-${id}@test.local`, emailVerified: true },
  })
  return id
}

async function makeDocument(
  text: string,
  parentId?: string,
  place: { ownerId: string; driveId: string } = { ownerId, driveId }
) {
  const id = uid('Item')
  await prisma.item.create({
    data: { id, name: `${id}.txt`, type: 'file', category: 'document', ...place, parentId, size: 0 },
  })
  await addPassages(id, [text])
  return id
}

const addPassages = (itemId: string, texts: string[]) =>
  upsertSearchChunks(
    itemId,
    texts.map((content, ord) => ({ ord, content, pageNum: null, section: null, charStart: 0, charEnd: content.length }))
  )

/** The browser's loop, with the vectors the model made of these passages. */
const read = () =>
  drainSpaceText(
    {
      waitUntilIdle: async () => {},
      next: () => findPendingSpaceText(ownerId, SPACE_TEXT_MODEL_ID),
      embed: async (passages) => passages.map((passage) => vectorOf.get(passage)!),
      save: async (itemId, vectors) => {
        await saveSpaceVectors(ownerId, { itemId, model: SPACE_TEXT_MODEL_ID, kind: 'text', vectors })
      },
    },
    new AbortController().signal
  )

/** One round of it: the next file, as a tab closed right after leaves it. */
async function readOne(userId = ownerId) {
  const { itemId, chunks } = (await findPendingSpaceText(userId, SPACE_TEXT_MODEL_ID))!
  const vectors = chunks.map(({ id, content }) => ({ chunkId: id, vector: vectorOf.get(content)! }))
  await saveSpaceVectors(userId, { itemId, model: SPACE_TEXT_MODEL_ID, kind: 'text', vectors })
}

const search = (vector: string, extra: { scope?: { kind: 'folder'; id: string } } = {}) =>
  // Words no passage has, so only the vectors can find anything.
  searchItemsHybrid({
    ownerId,
    query: 'qzxjv wqkzj',
    vector: decode(vector),
    spaceModel: SPACE_TEXT_MODEL_ID,
    ...extra,
  })

beforeAll(async () => {
  ownerId = await makeUser()
  strangerId = await makeUser()
  driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId } })
  for (const language of ['he', 'en'] as const)
    for (const { text } of fixture[language]) ids[language].push(await makeDocument(text))
}, 60_000)

afterAll(() => wipeTestUsers([ownerId, strangerId, ...others]))

describe("a drive's text in One Space", () => {
  it('is ready only once every passage has been read, and never for a drive without text', async () => {
    expect(fixture.model).toBe(SPACE_TEXT_MODEL_ID)
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(false)
    expect(await isSpaceTextReady(strangerId, SPACE_TEXT_MODEL_ID)).toBe(false)
    expect(await findPendingSpaceText(strangerId, SPACE_TEXT_MODEL_ID)).toBeNull()

    // One file short of the whole drive is not enough the first time.
    const all = fixture.he.length + fixture.en.length
    for (let i = 1; i < all; i++) await readOne()
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(false)
    expect(await read()).toBe(1)
    expect(await findPendingSpaceText(ownerId, SPACE_TEXT_MODEL_ID)).toBeNull()
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(true)
    // Another model's vectors don't count.
    expect(await isSpaceTextReady(ownerId, 'another-model@1')).toBe(false)
  })

  it('finds the right document for Hebrew and English questions', async () => {
    const documents = (['he', 'en'] as const).flatMap((language) =>
      fixture[language].map(({ vector }, i) => ({ id: ids[language][i]!, vector: decode(vector) }))
    )
    let hebrewInHebrew = 0
    let inFirstFive = 0
    for (const { finds, vector } of fixture.queries) {
      const { items } = await search(vector)
      const query = decode(vector)
      const byModel = documents
        .map(({ id, vector: v }) => ({ id, score: v.reduce((sum, x, i) => sum + x * query[i]!, 0) }))
        .sort((x, y) => y.score - x.score)
        .map(({ id }) => id)
      // The search adds and loses nothing: its order is the model's own.
      expect(items.length).toBeGreaterThan(0)
      expect(items.map((item) => item.id)).toEqual(byModel.slice(0, items.length))
      if (!items.slice(0, 5).some((item) => item.id === ids[finds[0]][finds[1]])) continue
      inFirstFive++
      if (finds[0] === 'he') hebrewInHebrew++
    }
    // Every Hebrew question about a Hebrew document. The two of 20 that miss are
    // Hebrew questions about English ones, which the model itself ranks 9th and 16th.
    expect(hebrewInHebrew).toBe(8)
    expect(inFirstFive).toBe(18)
  })

  it('shows only the files that stand out, with the passage and its real score', async () => {
    const { finds, vector } = fixture.queries[0]!
    const { items } = await search(vector)
    expect(items.length).toBeLessThan(10)
    const found = items.find((item) => item.id === ids[finds[0]][finds[1]])!
    expect(found.matchKind).toBe('semantic')
    const { text, vector: stored } = fixture[finds[0]][finds[1]]!
    expect(found.passage!.content).toBe(text)
    const query = decode(vector)
    const cosine = decode(stored).reduce((sum, x, i) => sum + x * query[i]!, 0)
    expect(found.passage!.similarity).toBeCloseTo(cosine, 4)
  })

  it('searches inside a folder only', async () => {
    const folder = uid('Item')
    await prisma.item.create({
      data: { id: folder, name: 'Folder', type: 'folder', ownerId, driveId, size: 0 },
    })
    const { finds, vector } = fixture.queries[0]!
    const inside = await makeDocument(fixture[finds[0]][finds[1]]!.text, folder)
    await read()
    const { items } = await search(vector, { scope: { kind: 'folder', id: folder } })
    expect(items.map((item) => item.id)).toEqual([inside])
  })

  it("reads and finds what a guest uploaded to the drive, not what the owner uploaded to another", async () => {
    const guestDrive = uid('Drive')
    await prisma.drive.create({ data: { id: guestDrive, ownerId: strangerId } })
    const { finds, vector } = fixture.queries[0]!
    const { text } = fixture[finds[0]][finds[1]]!
    const byGuest = await makeDocument(text, undefined, { ownerId: strangerId, driveId })
    const elsewhere = await makeDocument(text, undefined, { ownerId, driveId: guestDrive })
    expect(await read()).toBe(1)
    const found = (await search(vector)).items.map((item) => item.id)
    expect(found).toContain(byGuest)
    expect(found).not.toContain(elsewhere)
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(true)
  })

  it('keeps answering while a new file waits to be read, and finds that file by its words', async () => {
    const { finds, vector } = fixture.queries[0]!
    const { text } = fixture[finds[0]][finds[1]]!
    const uploaded = await makeDocument(`zqvortex ${text}`)
    expect((await findPendingSpaceText(ownerId, SPACE_TEXT_MODEL_ID))!.itemId).toBe(uploaded)
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(true)

    // The files it has read are still found by meaning.
    const byMeaning = (await search(vector)).items.map((item) => item.id)
    expect(byMeaning).toContain(ids[finds[0]][finds[1]])
    expect(byMeaning).not.toContain(uploaded)
    // The new one has no vector yet, but its words are there.
    await upsertSearchContent(uploaded, `zqvortex ${text}`)
    const byWords = await searchItemsHybrid({
      ownerId,
      query: 'zqvortex',
      vector: decode(vector),
      spaceModel: SPACE_TEXT_MODEL_ID,
    })
    expect(byWords.items.find((item) => item.id === uploaded)?.matchKind).toBe('content')
    await prisma.item.delete({ where: { id: uploaded } })
  })

  it('leaves a drive to the old model while most of its files wait to be read', async () => {
    const id = await makeUser()
    others.push(id)
    const place = { ownerId: id, driveId: uid('Drive') }
    await prisma.drive.create({ data: { id: place.driveId, ownerId: id } })
    const add = (i: number) => makeDocument(fixture.he[i]!.text, undefined, place)
    const ready = () => isSpaceTextReady(id, SPACE_TEXT_MODEL_ID)

    await add(0)
    await readOne(id)
    expect(await ready()).toBe(true)
    await add(1)
    expect(await ready()).toBe(true)
    await add(2)
    expect(await ready()).toBe(false)
    await readOne(id)
    expect(await ready()).toBe(true)
  })

  it('asks for a file again when its text was written again, and answers meanwhile', async () => {
    const itemId = ids.he[0]!
    await addPassages(itemId, [fixture.he[1]!.text, fixture.he[2]!.text])
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(true)
    const next = await findPendingSpaceText(ownerId, SPACE_TEXT_MODEL_ID)
    expect(next).toMatchObject({
      itemId,
      chunks: [{ content: fixture.he[1]!.text }, { content: fixture.he[2]!.text }],
    })
    expect(await read()).toBe(2)
    expect(await isSpaceTextReady(ownerId, SPACE_TEXT_MODEL_ID)).toBe(true)
  })

  it('stops when a passage it saved comes back as unread', async () => {
    const next = { itemId: 'itm_1', chunks: [{ id: 'chk_1', content: fixture.he[0]!.text }] }
    await expect(
      drainSpaceText(
        {
          waitUntilIdle: async () => {},
          next: async () => next,
          embed: async (passages) => passages.map((passage) => vectorOf.get(passage)!),
          save: async () => {},
        },
        new AbortController().signal
      )
    ).rejects.toThrow('came back as unread')
  })
})
