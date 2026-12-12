import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/services/db'
import {
  type AudioMomentInput,
  canSearchSounds,
  saveAudioMoments,
  searchSounds,
} from '@/services/earmark-actions'
import { soundSearchRouteOutput } from '@/schemas/api.schemas'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import {
  EARMARK_MAX_MOMENTS_PER_SAVE,
  EARMARK_MIN_SCORE,
  EARMARK_VECTOR_DIM,
} from '@/utils/earmark'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * Earmark's sound index against a live database (CI provides one, with
 * pgvector): who may write moments, what a batch writes, and what a sound
 * search returns. Scores are checked against cosines computed here from the
 * same vectors, so they are the database's real `<=>` results.
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) =>
  toObjectId(getPrefixForModel(model))
const FORBIDDEN = { errorCode: 'FORBIDDEN', status: 403 }
const INVALID = { errorCode: 'INVALID_INPUT', status: 400 }

/** A unit vector with the given weights on the given dimensions. */
function unit(weights: Record<number, number>): number[] {
  const v = new Array<number>(EARMARK_VECTOR_DIM).fill(0)
  for (const [i, w] of Object.entries(weights)) v[Number(i)] = w
  const norm = Math.hypot(...v)
  return v.map((x) => x / norm)
}

const cosine = (a: number[], b: number[]) =>
  a.reduce((sum, x, i) => sum + x * b[i]!, 0)

let ownerId: string
let strangerId: string
let driveId: string
let strangerDriveId: string

async function makeItem(
  name: string,
  opts: {
    category?: 'audio' | 'video' | 'image'
    owner?: string
    status?: 'normal' | 'trashed'
  } = {}
) {
  const id = uid('Item')
  const owner = opts.owner ?? ownerId
  await prisma.item.create({
    data: {
      id,
      name,
      type: 'file',
      category: opts.category ?? 'audio',
      status: opts.status ?? 'normal',
      ownerId: owner,
      driveId: owner === ownerId ? driveId : strangerDriveId,
      parentId: null,
      size: 0,
    },
  })
  return id
}

async function grant(userId: string, itemId: string, role: 'read' | 'write') {
  await prisma.permission.create({
    data: {
      id: uid('Permission'),
      itemId,
      roles: role,
      users: { connect: { id: userId } },
    },
  })
}

/** The item's moments as stored, vectors read back as text. */
async function storedMoments(itemId: string) {
  const rows = await prisma.$queryRaw<
    { tStart: number; tEnd: number; vector: string }[]
  >`
    SELECT "tStart", "tEnd", "vector"::text AS "vector" FROM "AudioMoment"
    WHERE "itemId" = ${itemId} ORDER BY "tStart"
  `
  return rows.map((r) => ({
    tStart: r.tStart,
    tEnd: r.tEnd,
    vector: JSON.parse(r.vector) as number[],
  }))
}

const moment = (
  tStart: number,
  vector: number[],
  length = 10
): AudioMomentInput => ({ tStart, tEnd: tStart + length, vector })

beforeAll(async () => {
  ownerId = uid('User')
  await prisma.user.create({
    data: {
      id: ownerId,
      name: 'Earmark owner',
      email: `earmark-${ownerId}@test.local`,
      emailVerified: true,
    },
  })
  driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId } })
  strangerId = uid('User')
  await prisma.user.create({
    data: {
      id: strangerId,
      name: 'Earmark stranger',
      email: `earmark-${strangerId}@test.local`,
      emailVerified: true,
    },
  })
  strangerDriveId = uid('Drive')
  await prisma.drive.create({
    data: { id: strangerDriveId, ownerId: strangerId },
  })
})

afterAll(async () => {
  await prisma.permission.deleteMany({
    where: { users: { some: { id: { in: [ownerId, strangerId] } } } },
  })
  await wipeTestUsers([ownerId, strangerId])
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } })
})

describe('saveAudioMoments', () => {
  it('stores each moment with its time range and its vector', async () => {
    const item = await makeItem('rain.wav')
    const a = unit({ 0: 1, 1: 0.25 })
    const b = unit({ 2: 1 })
    await expect(
      saveAudioMoments(ownerId, {
        itemId: item,
        moments: [moment(0, a), moment(10, b, 4.5)],
      })
    ).resolves.toEqual({ saved: 2 })

    const stored = await storedMoments(item)
    expect(stored.map(({ tStart, tEnd }) => [tStart, tEnd])).toEqual([
      [0, 10],
      [10, 14.5],
    ])
    // pgvector keeps float4: the stored vector is the input to float32 precision.
    stored[0]!.vector.forEach((x, i) => expect(x).toBeCloseTo(a[i]!, 6))
    stored[1]!.vector.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 6))
  })

  it('accepts a video item', async () => {
    const item = await makeItem('gong.mp4', { category: 'video' })
    await expect(
      saveAudioMoments(ownerId, {
        itemId: item,
        moments: [moment(0, unit({ 3: 1 }))],
      })
    ).resolves.toEqual({ saved: 1 })
  })

  it('rewrites a retried batch instead of adding it again', async () => {
    const item = await makeItem('retry.ogg')
    const v = unit({ 4: 1 })
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(0, v), moment(10, v)],
    })
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(0, v, 8), moment(10, v)],
    })
    const stored = await storedMoments(item)
    expect(stored.map(({ tStart, tEnd }) => [tStart, tEnd])).toEqual([
      [0, 8],
      [10, 20],
    ])
  })

  it('adds a later batch to the earlier ones', async () => {
    const item = await makeItem('long.flac')
    const v = unit({ 5: 1 })
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(0, v), moment(10, v)],
      replace: true,
    })
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(20, v), moment(30, v)],
    })
    expect((await storedMoments(item)).map((m) => m.tStart)).toEqual([
      0, 10, 20, 30,
    ])
  })

  it('drops the previous run when replace is set', async () => {
    const item = await makeItem('rerun.mp3')
    const v = unit({ 6: 1 })
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(0, v), moment(10, v), moment(20, v)],
    })
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(5, v)],
      replace: true,
    })
    expect((await storedMoments(item)).map((m) => m.tStart)).toEqual([5])
  })

  it('refuses a user with no access, and writes nothing', async () => {
    const item = await makeItem('not-yours.wav')
    await expect(
      saveAudioMoments(strangerId, {
        itemId: item,
        moments: [moment(0, unit({ 0: 1 }))],
      })
    ).rejects.toMatchObject(FORBIDDEN)
    expect(await storedMoments(item)).toEqual([])
  })

  it('refuses a user who may only read the item', async () => {
    const item = await makeItem('read-only.wav')
    await grant(strangerId, item, 'read')
    await expect(
      saveAudioMoments(strangerId, {
        itemId: item,
        moments: [moment(0, unit({ 0: 1 }))],
      })
    ).rejects.toMatchObject(FORBIDDEN)
    expect(await storedMoments(item)).toEqual([])
  })

  it('lets a user with write access save', async () => {
    const item = await makeItem('shared-write.wav')
    await grant(strangerId, item, 'write')
    await expect(
      saveAudioMoments(strangerId, {
        itemId: item,
        moments: [moment(0, unit({ 7: 1 }))],
      })
    ).resolves.toEqual({ saved: 1 })
  })

  it('refuses an item with no sound track', async () => {
    const item = await makeItem('photo.jpg', { category: 'image' })
    await expect(
      saveAudioMoments(ownerId, {
        itemId: item,
        moments: [moment(0, unit({ 0: 1 }))],
      })
    ).rejects.toMatchObject(INVALID)
    expect(await storedMoments(item)).toEqual([])
  })

  it.each([
    [
      'a vector of the wrong width',
      [{ tStart: 0, tEnd: 10, vector: [1, 0, 0] }],
    ],
    [
      'a vector with a non-finite value',
      [
        {
          tStart: 0,
          tEnd: 10,
          vector: unit({ 0: 1 }).map((x, i) => (i === 9 ? Number.NaN : x)),
        },
      ],
    ],
    [
      'an end before the start',
      [{ tStart: 10, tEnd: 5, vector: unit({ 0: 1 }) }],
    ],
    ['a negative start', [{ tStart: -1, tEnd: 5, vector: unit({ 0: 1 }) }]],
    [
      'two moments with the same start',
      [moment(0, unit({ 0: 1 })), moment(0, unit({ 1: 1 }))],
    ],
  ])('refuses %s, and writes nothing', async (_, moments) => {
    const item = await makeItem('bad-batch.wav')
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(100, unit({ 8: 1 }))],
    })
    await expect(
      saveAudioMoments(ownerId, { itemId: item, moments, replace: true })
    ).rejects.toMatchObject(INVALID)
    // The refused batch didn't replace the earlier one either.
    expect((await storedMoments(item)).map((m) => m.tStart)).toEqual([100])
  })

  it('refuses a batch over the limit', async () => {
    const item = await makeItem('too-many.wav')
    const v = unit({ 0: 1 })
    const moments = Array.from(
      { length: EARMARK_MAX_MOMENTS_PER_SAVE + 1 },
      (_, i) => moment(i * 10, v)
    )
    await expect(
      saveAudioMoments(ownerId, { itemId: item, moments })
    ).rejects.toMatchObject(INVALID)
    expect(await storedMoments(item)).toEqual([])
  })

  it('goes with the item when the item is deleted', async () => {
    const item = await makeItem('deleted.wav')
    await saveAudioMoments(ownerId, {
      itemId: item,
      moments: [moment(0, unit({ 0: 1 }))],
    })
    await prisma.item.delete({ where: { id: item } })
    expect(await prisma.audioMoment.count({ where: { itemId: item } })).toBe(0)
  })
})

describe('searchSounds', () => {
  // Dimensions 400+ keep these vectors orthogonal to the ones saved above.
  const query = unit({ 400: 1, 401: 0.5 })
  const near = unit({ 400: 1 })
  const middle = unit({ 400: 1, 402: 1 })
  const side = unit({ 401: 1 })
  const far = unit({ 403: 1 })
  let best: string
  let second: string

  beforeAll(async () => {
    best = await makeItem('thunder.wav')
    await saveAudioMoments(ownerId, {
      itemId: best,
      moments: [
        moment(0, far),
        moment(10, side),
        moment(20, near),
        moment(30, middle),
      ],
    })
    second = await makeItem('drizzle.mp4', { category: 'video' })
    await saveAudioMoments(ownerId, {
      itemId: second,
      moments: [moment(5, middle)],
    })

    const theirs = await makeItem('their-thunder.wav', { owner: strangerId })
    await saveAudioMoments(strangerId, {
      itemId: theirs,
      moments: [moment(0, near)],
    })
    const trashed = await makeItem('trashed-thunder.wav', { status: 'trashed' })
    await saveAudioMoments(ownerId, {
      itemId: trashed,
      moments: [moment(0, near)],
    })
  })

  it("ranks the user's files by their best moment, with real cosine scores", async () => {
    const { items } = await searchSounds(ownerId, { vector: query })
    const ours = items.filter((m) => m.itemId === best || m.itemId === second)
    expect(ours.map((m) => m.itemId)).toEqual([best, second])
    expect(ours[0]!.score).toBeCloseTo(cosine(query, near), 5)
    expect(ours[1]!.score).toBeCloseTo(cosine(query, middle), 5)
  })

  it("lists a file's three closest moments, best first", async () => {
    const { items } = await searchSounds(ownerId, { vector: query })
    const thunder = items.find((m) => m.itemId === best)!
    expect(thunder.moments).toEqual([
      { tStart: 20, tEnd: 30, score: expect.closeTo(cosine(query, near), 5) },
      { tStart: 30, tEnd: 40, score: expect.closeTo(cosine(query, middle), 5) },
      { tStart: 10, tEnd: 20, score: expect.closeTo(cosine(query, side), 5) },
    ])
  })

  it("leaves out other people's files and trashed files", async () => {
    const { items } = await searchSounds(ownerId, { vector: query })
    const names = await prisma.item.findMany({
      where: { id: { in: items.map((m) => m.itemId) } },
      select: { name: true },
    })
    expect(names.map((n) => n.name)).not.toContain('their-thunder.wav')
    expect(names.map((n) => n.name)).not.toContain('trashed-thunder.wav')
  })

  it('brings each file as the search card shows it', async () => {
    const { items } = await searchSounds(ownerId, { vector: query })
    const thunder = items.find((m) => m.itemId === best)!
    expect(thunder.item).toMatchObject({
      id: best,
      name: 'thunder.wav',
      ownerId,
      status: 'normal',
    })
    // Its last moment starts at 30 s; moments are 10 s long.
    expect(thunder.indexedSeconds).toBe(40)
    expect(Array.isArray(thunder.item.thumbnails)).toBe(true)
    expect(thunder.item).toHaveProperty('favorites')
    expect(thunder.item).toHaveProperty('parent')
  })

  it('serializes as JSON once the route output schema has run', async () => {
    const found = await searchSounds(ownerId, { vector: query })
    // Item sizes are BigInt; the resource route answers with Response.json().
    expect(() => JSON.stringify(found)).toThrow(/BigInt/)
    const sent = JSON.parse(JSON.stringify(soundSearchRouteOutput.parse(found)))
    const thunder = sent.items.find((m: { itemId: string }) => m.itemId === best)
    expect(thunder.item.size).toBeTypeOf('number')
    expect(thunder.moments).toHaveLength(3)
  })

  it('leaves out a file with no moment that sounds like the words', async () => {
    // `far` is orthogonal to the query: a cosine of 0, under the floor.
    const hum = await makeItem('fridge-hum.wav')
    await saveAudioMoments(ownerId, { itemId: hum, moments: [moment(0, far)] })
    expect(cosine(query, far)).toBeLessThan(EARMARK_MIN_SCORE)

    const { items } = await searchSounds(ownerId, { vector: query })
    expect(items.map((m) => m.itemId)).not.toContain(hum)
    // Every moment shown clears the floor too, not only each file's best.
    const thunder = items.find((m) => m.itemId === best)!
    expect(thunder.moments.map((m) => m.tStart)).not.toContain(0)
    for (const m of items.flatMap((i) => i.moments))
      expect(m.score).toBeGreaterThanOrEqual(EARMARK_MIN_SCORE)

    const lowered = await searchSounds(ownerId, { vector: query, minScore: -1 })
    expect(lowered.items.map((m) => m.itemId)).toContain(hum)
  })

  it('stops at take files', async () => {
    const { items } = await searchSounds(ownerId, { vector: query, take: 1 })
    expect(items.map((m) => m.itemId)).toEqual([best])
  })

  it.each([
    ['a vector of the wrong width', [1, 2, 3]],
    ['something that is not an array', 'thunder'],
    [
      'a vector with a non-finite value',
      query.map((x, i) => (i === 0 ? Number.POSITIVE_INFINITY : x)),
    ],
  ])('refuses %s', async (_, vector) => {
    await expect(searchSounds(ownerId, { vector })).rejects.toMatchObject(
      INVALID
    )
  })
})

describe('canSearchSounds', () => {
  const setSoundSearch = (userId: string, on: boolean) =>
    prisma.userPreference.upsert({
      where: { userId },
      create: { userId, aiSoundSearch: on },
      update: { aiSoundSearch: on },
    })

  it('is off while the user has Sound search off, even with files indexed', async () => {
    await setSoundSearch(ownerId, false)
    expect(await canSearchSounds(ownerId)).toBe(false)
  })

  it('is on once Sound search is on and a file of theirs is indexed', async () => {
    await setSoundSearch(ownerId, true)
    expect(await canSearchSounds(ownerId)).toBe(true)
  })

  it('is off with Sound search on but nothing indexed yet', async () => {
    const quietId = uid('User')
    await prisma.user.create({
      data: {
        id: quietId,
        name: 'Earmark quiet',
        email: `earmark-${quietId}@test.local`,
        emailVerified: true,
      },
    })
    try {
      await setSoundSearch(quietId, true)
      expect(await canSearchSounds(quietId)).toBe(false)
    } finally {
      await wipeTestUsers([quietId])
      await prisma.user.deleteMany({ where: { id: quietId } })
    }
  })
})
