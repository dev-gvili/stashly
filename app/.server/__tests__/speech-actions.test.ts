import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AI_RESULT_VERSIONS } from '@/ai/results'
import { prisma } from '@/services/db'
import { getHitPassages, searchItemsHybrid } from '@/services/search-actions'
import { getSpeechProgress, saveSpeech } from '@/services/speech-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * Speech is saved a stretch at a time as `SearchChunk` rows. What has to hold:
 * the text is never lost, doubled or mixed by a closed tab, a retried save or a
 * second tab, and a word search finds it with the second to open at. Needs a
 * live database (CI provides one).
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) =>
  toObjectId(getPrefixForModel(model))
const FORBIDDEN = { errorCode: 'FORBIDDEN', status: 403 }
const CONFLICT = { errorCode: 'CONFLICT', status: 409 }
const madeBy = {
  schemaVersion: AI_RESULT_VERSIONS.transcribe,
  models: [
    {
      repo: 'TelegramMessenger/TinyASR',
      revision: 'a'.repeat(40),
      file: 'models/he.tzf.gz',
      dtype: 'q4' as const,
      backend: 'wasm' as const,
    },
  ],
}

// Sentences of the FLEURS recording in tests/e2e/transcribe/clips/he.ogg.
const FIRST = {
  content: 'עוצמתה החודרת השפיעה על כולם, מהמלך לאזרח הפשוט.',
  tStart: 0.6,
  tEnd: 5.2,
}
const SECOND = {
  content: 'יש הרבה השפעות חברתיות ופוליטיות.',
  tStart: 31,
  tEnd: 35.5,
}
const THIRD = {
  content: 'The main local beer is Number One.',
  tStart: 62,
  tEnd: 66,
}

let ownerId: string
let strangerId: string
let driveId: string

async function makeRecording(category: 'audio' | 'document' = 'audio') {
  const id = uid('Item')
  await prisma.item.create({
    data: {
      id,
      name: `${id}.ogg`,
      type: 'file',
      category,
      status: 'normal',
      ownerId,
      driveId,
      parentId: null,
      size: 0,
    },
  })
  return id
}

const save = (
  itemId: string,
  after: number | null,
  passages: (typeof FIRST)[],
  done = false,
  userId = ownerId
) => saveSpeech(userId, { itemId, after, passages, done, madeBy })
const rowsOf = (itemId: string) =>
  prisma.searchChunk.findMany({
    where: { itemId },
    orderBy: { ord: 'asc' },
    select: {
      ord: true,
      content: true,
      charStart: true,
      charEnd: true,
      tStart: true,
      tEnd: true,
    },
  })
const wholeTextOf = async (itemId: string) =>
  (
    await prisma.search.findUnique({
      where: { itemId },
      select: { content: true },
    })
  )?.content ?? null

beforeAll(async () => {
  ownerId = uid('User')
  strangerId = uid('User')
  for (const id of [ownerId, strangerId])
    await prisma.user.create({
      data: {
        id,
        name: 'Speech tester',
        email: `speech-${id}@test.local`,
        emailVerified: true,
      },
    })
  driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId } })
})

afterAll(async () => {
  await prisma.permission.deleteMany({
    where: { users: { some: { id: strangerId } } },
  })
  await wipeTestUsers([ownerId, strangerId])
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } })
})

describe('who may save speech', () => {
  it('refuses someone who can only read the file, and saves nothing', async () => {
    const item = await makeRecording()
    await prisma.permission.create({
      data: {
        id: uid('Permission'),
        itemId: item,
        roles: 'read',
        users: { connect: { id: strangerId } },
      },
    })
    await expect(
      save(item, null, [FIRST], false, strangerId)
    ).rejects.toMatchObject(FORBIDDEN)
    await expect(getSpeechProgress(strangerId, item)).rejects.toMatchObject(
      FORBIDDEN
    )
    expect(await rowsOf(item)).toEqual([])
  })

  it('lets someone who can edit the file save it', async () => {
    const item = await makeRecording()
    await prisma.permission.create({
      data: {
        id: uid('Permission'),
        itemId: item,
        roles: 'write',
        users: { connect: { id: strangerId } },
      },
    })
    await save(item, null, [FIRST], false, strangerId)
    expect(await rowsOf(item)).toHaveLength(1)
  })

  it('refuses a file with no sound', async () => {
    const item = await makeRecording('document')
    await expect(save(item, null, [FIRST])).rejects.toMatchObject({
      status: 400,
    })
  })
})

describe('saving a stretch at a time', () => {
  it('keeps the order, the seconds and offsets into the whole text', async () => {
    const item = await makeRecording()
    const first = await save(item, null, [FIRST])
    expect(first).toEqual([
      { id: expect.any(String), ord: 0, content: FIRST.content },
    ])
    await save(item, FIRST.tEnd, [SECOND, THIRD])
    await save(item, THIRD.tEnd, [], true)

    const rows = await rowsOf(item)
    expect(
      rows.map(({ ord, content, tStart, tEnd }) => ({
        ord,
        content,
        tStart,
        tEnd,
      }))
    ).toEqual([
      { ord: 0, ...FIRST },
      { ord: 1, ...SECOND },
      { ord: 2, ...THIRD },
    ])
    const text = (await wholeTextOf(item))!
    expect(text).toBe(
      [FIRST, SECOND, THIRD].map(({ content }) => content).join(' ')
    )
    for (const { content, charStart, charEnd } of rows)
      expect(text.slice(charStart, charEnd)).toBe(content)
  })

  it('says how far it is, for the next run', async () => {
    const item = await makeRecording()
    expect(await getSpeechProgress(ownerId, item)).toEqual({
      savedTo: null,
      words: 0,
      complete: false,
      files: [],
    })
    await save(item, null, [FIRST])
    expect(await getSpeechProgress(ownerId, item)).toEqual({
      savedTo: FIRST.tEnd,
      words: 8,
      complete: false,
      files: ['models/he.tzf.gz'],
    })
    await save(item, FIRST.tEnd, [], true)
    expect(await getSpeechProgress(ownerId, item)).toMatchObject({
      savedTo: FIRST.tEnd,
      complete: true,
    })
  })

  it('records a recording where nobody speaks as done, with no text', async () => {
    const item = await makeRecording()
    await save(item, null, [], true)
    expect(await getSpeechProgress(ownerId, item)).toMatchObject({
      savedTo: null,
      words: 0,
      complete: true,
    })
    expect(await wholeTextOf(item)).toBeNull()
  })

  it('answers a save sent twice with the same rows, and stores them once', async () => {
    const item = await makeRecording()
    await save(item, null, [FIRST])
    const once = await save(item, FIRST.tEnd, [SECOND])
    const twice = await save(item, FIRST.tEnd, [SECOND])
    expect(twice).toEqual(once)
    expect(await rowsOf(item)).toHaveLength(2)
  })

  it('refuses a second tab that is behind, or starts over', async () => {
    const item = await makeRecording()
    await save(item, null, [FIRST])
    await save(item, FIRST.tEnd, [SECOND])
    await expect(
      save(item, FIRST.tEnd, [{ ...THIRD, tStart: 20 }])
    ).rejects.toMatchObject(CONFLICT)
    await expect(
      save(item, null, [{ ...FIRST, tStart: 1 }])
    ).rejects.toMatchObject(CONFLICT)
    expect((await rowsOf(item)).map(({ content }) => content)).toEqual([
      FIRST.content,
      SECOND.content,
    ])
  })

  it('lets one of two saves at the same moment through', async () => {
    const item = await makeRecording()
    await save(item, null, [FIRST])
    const both = await Promise.allSettled([
      save(item, FIRST.tEnd, [SECOND]),
      save(item, FIRST.tEnd, [
        { ...SECOND, content: 'Another tab heard this.' },
      ]),
    ])
    expect(both.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(both.find((result) => result.status === 'rejected')).toMatchObject({
      reason: CONFLICT,
    })
    expect(await rowsOf(item)).toHaveLength(2)
  })

  it('replaces the text an older version of the model wrote', async () => {
    const item = await makeRecording()
    await saveSpeech(ownerId, {
      itemId: item,
      after: null,
      passages: [FIRST, SECOND],
      done: true,
      madeBy,
    })
    await prisma.derivedArtifact.updateMany({
      where: { itemId: item },
      data: { schemaVersion: 0 },
    })
    expect(await getSpeechProgress(ownerId, item)).toMatchObject({
      savedTo: null,
      complete: false,
    })
    await save(item, null, [THIRD], true)
    expect((await rowsOf(item)).map(({ content }) => content)).toEqual([
      THIRD.content,
    ])
    expect(await wholeTextOf(item)).toBe(THIRD.content)
  })

  it('refuses passages out of order', async () => {
    const item = await makeRecording()
    await expect(save(item, null, [SECOND, FIRST])).rejects.toMatchObject({
      status: 400,
    })
  })
})

describe('what the rest of the app reads', () => {
  it('writes the whole text again only when it has grown by half, and at the end', async () => {
    const item = await makeRecording()
    const passage = (index: number) => ({
      content: `part ${index} ${'x'.repeat(90)}`,
      tStart: index * 30,
      tEnd: index * 30 + 29,
    })
    let written = 0
    let before: string | null = null
    for (let index = 0; index < 20; index++) {
      await save(item, index ? (index - 1) * 30 + 29 : null, [passage(index)])
      const text = await wholeTextOf(item)
      if (text !== before) written++
      before = text
    }
    expect(written).toBeLessThan(10)
    await save(item, 19 * 30 + 29, [], true)
    expect(await wholeTextOf(item)).toContain('part 19')
  })

  it('finds a spoken word and says which second to open at', async () => {
    const item = await makeRecording()
    await save(item, null, [FIRST, SECOND], true)
    const { items } = await searchItemsHybrid({ ownerId, query: 'חברתיות' })
    const found = items.find(({ id }) => id === item)
    expect(found).toMatchObject({ matchKind: 'content', hitCount: 1 })
    // The word is 16 of 33 characters into a passage said from 31 to 35.5.
    expect(found!.passage!.openAt).toBeGreaterThanOrEqual(SECOND.tStart)
    expect(found!.passage!.openAt).toBeLessThan(SECOND.tEnd)
    expect(found!.passage).toMatchObject({ pageNum: null, lineNum: null })

    const { passages, total } = await getHitPassages({
      userId: ownerId,
      itemId: item,
      query: 'חברתיות',
    })
    expect(total).toBe(1)
    expect(passages[0]!.openAt).toBe(found!.passage!.openAt)
  })

  it('drops a share scan made before the text was there', async () => {
    const item = await makeRecording()
    await save(item, null, [FIRST])
    await prisma.sensitiveScan.create({
      data: {
        id: uid('SensitiveScan'),
        itemId: item,
        status: 'complete',
        chunksScanned: 1,
        detectorsVersion: 1,
      },
    })
    await save(item, FIRST.tEnd, [SECOND])
    expect(await prisma.sensitiveScan.count({ where: { itemId: item } })).toBe(
      0
    )
  })

  it('goes away with the file', async () => {
    const item = await makeRecording()
    await save(item, null, [FIRST], true)
    await prisma.item.delete({ where: { id: item } })
    expect(await rowsOf(item)).toEqual([])
    expect(await wholeTextOf(item)).toBeNull()
  })
})
