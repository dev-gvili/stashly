import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/services/db'
import { saveSpaceVectors, searchSpace } from '@/services/space-actions'
import { upsertSearchChunks } from '@/services/search-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { SPACE_MAX_VECTORS_PER_SAVE, SPACE_VECTOR_DIM } from '@/utils/space'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * One Space's vectors against a live database with pgvector: who may write
 * them, what a save replaces, what follows a file's text, and what a search
 * finds. Scores are checked against cosines computed here.
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) =>
  toObjectId(getPrefixForModel(model))
const FORBIDDEN = { errorCode: 'FORBIDDEN', status: 403 }
const INVALID = { errorCode: 'INVALID_INPUT', status: 400 }
const MODEL = 'test-model@1'

/** A unit vector with the given weights on the given dimensions. */
function unit(weights: Record<number, number>): number[] {
  const v = new Array<number>(SPACE_VECTOR_DIM).fill(0)
  for (const [i, w] of Object.entries(weights)) v[Number(i)] = w
  const norm = Math.hypot(...v)
  return v.map((x) => x / norm)
}

let ownerId: string
let strangerId: string
const drives = new Map<string, string>()

async function makeUser(name: string) {
  const id = uid('User')
  await prisma.user.create({
    data: { id, name, email: `space-${id}@test.local`, emailVerified: true },
  })
  const driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId: id } })
  drives.set(id, driveId)
  return id
}

async function makeItem(
  category: 'document' | 'image' | 'video',
  {
    owner = ownerId,
    status = 'normal',
  }: { owner?: string; status?: 'normal' | 'trashed' } = {}
) {
  const id = uid('Item')
  await prisma.item.create({
    data: {
      id,
      name: category,
      type: 'file',
      category,
      status,
      ownerId: owner,
      driveId: drives.get(owner)!,
      size: 0,
    },
  })
  return id
}

/** Gives the item these passages through the app's own writer, and returns their ids in order. */
async function writePassages(itemId: string, passages: string[]) {
  let at = 0
  await upsertSearchChunks(
    itemId,
    passages.map((content) => {
      const charStart = at
      at += content.length
      return { content, pageNum: null, section: null, charStart, charEnd: at }
    })
  )
  const chunks = await prisma.searchChunk.findMany({
    where: { itemId },
    orderBy: { ord: 'asc' },
    select: { id: true },
  })
  return chunks.map((chunk) => chunk.id)
}

const stored = (itemId: string) =>
  prisma.spaceVector.findMany({
    where: { itemId },
    orderBy: [{ kind: 'asc' }, { ord: 'asc' }],
    select: { kind: true, ord: true, chunkId: true, tStart: true, model: true },
  })

beforeAll(async () => {
  ownerId = await makeUser('Space owner')
  strangerId = await makeUser('Space stranger')
})

afterAll(async () => {
  await prisma.permission.deleteMany({
    where: { users: { some: { id: strangerId } } },
  })
  await wipeTestUsers([ownerId, strangerId])
})

describe('saveSpaceVectors', () => {
  it("stores a passage's vector under the passage's own place in the file", async () => {
    const itemId = await makeItem('document')
    const [first, second] = await writePassages(itemId, ['one', 'two'])
    const saved = await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'text',
      vectors: [
        { chunkId: second!, vector: unit({ 1: 1 }) },
        { chunkId: first!, vector: unit({ 0: 1 }) },
      ],
    })
    expect(saved).toEqual({ saved: 2 })
    expect(await stored(itemId)).toEqual([
      { kind: 'text', ord: 0, chunkId: first, tStart: null, model: MODEL },
      { kind: 'text', ord: 1, chunkId: second, tStart: null, model: MODEL },
    ])
  })

  it('replaces instead of duplicating when a batch is sent again', async () => {
    const itemId = await makeItem('image')
    const photo = { itemId, kind: 'photo' as const }
    await saveSpaceVectors(ownerId, {
      ...photo,
      model: MODEL,
      vectors: [{ vector: unit({ 0: 1 }) }],
    })
    await saveSpaceVectors(ownerId, {
      ...photo,
      model: 'test-model@2',
      vectors: [{ vector: unit({ 5: 1 }) }],
    })
    expect(await stored(itemId)).toEqual([
      {
        kind: 'photo',
        ord: 0,
        chunkId: null,
        tStart: null,
        model: 'test-model@2',
      },
    ])
  })

  it("drops the last run's extra frames on replace, and leaves other kinds alone", async () => {
    const itemId = await makeItem('video')
    const [chunkId] = await writePassages(itemId, ['spoken words'])
    await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'text',
      vectors: [{ chunkId: chunkId!, vector: unit({ 0: 1 }) }],
    })
    const frame = (ord: number) => ({
      ord,
      tStart: ord * 2.5,
      vector: unit({ [ord]: 1 }),
    })
    await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'frame',
      vectors: [0, 1, 2].map(frame),
    })
    await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'frame',
      vectors: [frame(0)],
      replace: true,
    })
    expect(
      (await stored(itemId)).map(
        (row) => `${row.kind} ${row.ord} ${row.tStart}`
      )
    ).toEqual(['text 0 null', 'frame 0 0'])
  })

  it("loses a passage's vectors when the file's text is written again", async () => {
    const itemId = await makeItem('document')
    const [old] = await writePassages(itemId, ['old text'])
    const vectors = [{ chunkId: old!, vector: unit({ 0: 1 }) }]
    await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'text',
      vectors,
    })
    await writePassages(itemId, ['new text'])
    expect(await stored(itemId)).toEqual([])
    // A slow tab that read the old text saves nothing, and the count says so.
    expect(
      await saveSpaceVectors(ownerId, {
        itemId,
        model: MODEL,
        kind: 'text',
        vectors,
      })
    ).toEqual({ saved: 0 })
  })

  it("never files one item's vector under another item's passage", async () => {
    const itemId = await makeItem('document')
    const [foreign] = await writePassages(
      await makeItem('document', { owner: strangerId }),
      ['private']
    )
    const saved = await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'text',
      vectors: [{ chunkId: foreign!, vector: unit({ 0: 1 }) }],
    })
    expect(saved).toEqual({ saved: 0 })
  })

  it('goes with the file when the file is deleted', async () => {
    const itemId = await makeItem('image')
    await saveSpaceVectors(ownerId, {
      itemId,
      model: MODEL,
      kind: 'photo',
      vectors: [{ vector: unit({ 0: 1 }) }],
    })
    await prisma.item.delete({ where: { id: itemId } })
    expect(await stored(itemId)).toEqual([])
  })

  it('needs write access', async () => {
    const itemId = await makeItem('image')
    const params = {
      itemId,
      model: MODEL,
      kind: 'photo' as const,
      vectors: [{ vector: unit({ 0: 1 }) }],
    }
    await expect(saveSpaceVectors(strangerId, params)).rejects.toMatchObject(
      FORBIDDEN
    )
    await prisma.permission.create({
      data: {
        id: uid('Permission'),
        itemId,
        roles: 'read',
        users: { connect: { id: strangerId } },
      },
    })
    await expect(saveSpaceVectors(strangerId, params)).rejects.toMatchObject(
      FORBIDDEN
    )
    expect(await stored(itemId)).toEqual([])
  })

  it('refuses a batch that makes no sense', async () => {
    const image = await makeItem('image')
    const video = await makeItem('video')
    const vector = unit({ 0: 1 })
    const refused = (params: Parameters<typeof saveSpaceVectors>[1]) =>
      expect(saveSpaceVectors(ownerId, params)).rejects.toMatchObject(INVALID)
    await refused({
      itemId: video,
      model: MODEL,
      kind: 'photo',
      vectors: [{ vector }],
    })
    await refused({
      itemId: image,
      model: MODEL,
      kind: 'frame',
      vectors: [{ ord: 0, tStart: 0, vector }],
    })
    await refused({
      itemId: image,
      model: MODEL,
      kind: 'photo',
      vectors: [{ vector }, { vector }],
    })
    await refused({
      itemId: image,
      model: ' ',
      kind: 'photo',
      vectors: [{ vector }],
    })
    await refused({
      itemId: image,
      model: MODEL,
      kind: 'photo',
      vectors: [{ vector: vector.slice(1) }],
    })
    await refused({
      itemId: image,
      model: MODEL,
      kind: 'photo',
      vectors: [{ vector: vector.map(() => 0) }],
    })
    await refused({
      itemId: video,
      model: MODEL,
      kind: 'frame',
      vectors: [{ ord: -1, tStart: 0, vector }],
    })
    await refused({
      itemId: video,
      model: MODEL,
      kind: 'frame',
      vectors: [{ ord: 0, tStart: NaN, vector }],
    })
    const many = Array.from(
      { length: SPACE_MAX_VECTORS_PER_SAVE + 1 },
      (_, ord) => ({ ord, tStart: ord, vector })
    )
    await refused({ itemId: video, model: MODEL, kind: 'frame', vectors: many })
  })
})

describe('searchSpace', () => {
  it('returns each file once, by its closest vector, with the real cosine', async () => {
    const owner = await makeUser('Space searcher')
    try {
      const near = await makeItem('video', { owner })
      const far = await makeItem('video', { owner })
      const save = (
        itemId: string,
        vectors: { ord: number; tStart: number; vector: number[] }[]
      ) =>
        saveSpaceVectors(owner, {
          itemId,
          model: MODEL,
          kind: 'frame',
          vectors,
        })
      await save(near, [
        { ord: 0, tStart: 0, vector: unit({ 9: 1 }) },
        { ord: 1, tStart: 4, vector: unit({ 0: 3, 1: 4 }) },
      ])
      await save(far, [{ ord: 0, tStart: 7, vector: unit({ 0: 1, 1: 9 }) }])
      const { matches: found } = await searchSpace(owner, {
        vector: unit({ 0: 1 }),
        kind: 'frame',
        model: MODEL,
      })
      expect(found.map(({ score, ...rest }) => rest)).toEqual([
        { itemId: near, ord: 1, chunkId: null, tStart: 4 },
        { itemId: far, ord: 0, chunkId: null, tStart: 7 },
      ])
      expect(found[0]!.score).toBeCloseTo(0.6, 5)
      expect(found[1]!.score).toBeCloseTo(1 / Math.hypot(1, 9), 5)
      const { matches: one } = await searchSpace(owner, {
        vector: unit({ 0: 1 }),
        kind: 'frame',
        model: MODEL,
        take: 1,
      })
      expect(one.map((match) => match.itemId)).toEqual([near])
    } finally {
      await wipeTestUsers([owner])
    }
  })

  it("keeps to the owner's files in normal status, one kind and one model", async () => {
    const owner = await makeUser('Space filters')
    try {
      const vector = unit({ 3: 1 })
      const photo = async (
        opts: Parameters<typeof makeItem>[1],
        model = MODEL
      ) => {
        const itemId = await makeItem('image', opts)
        await saveSpaceVectors(opts?.owner ?? ownerId, {
          itemId,
          model,
          kind: 'photo',
          vectors: [{ vector }],
        })
        return itemId
      }
      const mine = await photo({ owner })
      await photo({ owner: strangerId })
      await photo({ owner }, 'other-model')
      await prisma.item.update({
        where: { id: await photo({ owner }) },
        data: { status: 'trashed' },
      })
      const video = await makeItem('video', { owner })
      await saveSpaceVectors(owner, {
        itemId: video,
        model: MODEL,
        kind: 'frame',
        vectors: [{ ord: 0, tStart: 0, vector }],
      })
      const { matches: found } = await searchSpace(owner, {
        vector,
        kind: 'photo',
        model: MODEL,
      })
      expect(found.map((match) => match.itemId)).toEqual([mine])
    } finally {
      await wipeTestUsers([owner])
    }
  })

  it("finds a small drive's file when other drives hold hundreds of closer ones", async () => {
    // Read through the index all drives share, the nearest rows are all the stranger's.
    const video = await makeItem('video', { owner: strangerId })
    for (let batch = 0; batch < 3; batch++) {
      const vectors = Array.from({ length: 200 }, (_, i) => {
        const ord = batch * 200 + i
        return { ord, tStart: ord, vector: unit({ 20: 1, [100 + ord]: 0.05 }) }
      })
      await saveSpaceVectors(strangerId, {
        itemId: video,
        model: MODEL,
        kind: 'frame',
        vectors,
      })
    }
    const mine = await makeItem('video')
    await saveSpaceVectors(ownerId, {
      itemId: mine,
      model: MODEL,
      kind: 'frame',
      vectors: [{ ord: 0, tStart: 1, vector: unit({ 20: 1, 21: 1 }) }],
    })
    const { matches: found } = await searchSpace(ownerId, {
      vector: unit({ 20: 1 }),
      kind: 'frame',
      model: MODEL,
    })
    expect(found[0]).toMatchObject({ itemId: mine })
  })

  it('has no index on the vectors, which would only slow each save', async () => {
    const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'SpaceVector'`
    expect(indexes.length).toBeGreaterThan(0)
    expect(indexes.filter(({ indexdef }) => /hnsw|ivfflat/i.test(indexdef))).toEqual([])
  })

  it('refuses a vector it cannot compare', async () => {
    const params = { kind: 'text' as const, model: MODEL }
    await expect(
      searchSpace(ownerId, { ...params, vector: [1, 2] })
    ).rejects.toMatchObject(INVALID)
    await expect(
      searchSpace(ownerId, { ...params, vector: 'x' })
    ).rejects.toMatchObject(INVALID)
  })
})
