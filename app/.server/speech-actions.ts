/**
 * Where speech becomes stored text: the passages the browser's speech model
 * writes for an audio or video file (`app/ai/features/transcribe/`). They are
 * ordinary `SearchChunk` rows, so search, One Space and the share scan read
 * them like any other text, with `tStart` and `tEnd` saying when they are said.
 */
import { AI_RESULT_VERSIONS, type MadeBy } from '@/ai/results'
import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import {
  artifactUpsert,
  madeByColumns,
} from '@/services/derived-artifact-actions'
import { assertItemAccess } from '@/services/permission-actions'
import { track } from '@/services/vinktar'
import type { SpeechProgress } from '@/types/api.types'
import { StashlyError, StashlyErrorCode } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { stripNulChars } from '@/utils/search-text'

/** Item categories speech is written for. */
const SPOKEN_CATEGORIES = new Set(['audio', 'video'])

/** Text that has grown this much is worth indexing again before the end. */
const REINDEX_GROWTH = 1.5

export interface SpeechPassageInput {
  content: string
  /** Seconds into the recording. */
  tStart: number
  tEnd: number
}

const sameTime = (a: number | null, b: number | null) =>
  a === b || (a !== null && b !== null && Math.abs(a - b) < 0.001)

const conflict = () =>
  new StashlyError(
    StashlyErrorCode.CONFLICT,
    'This recording is being written somewhere else.'
  )

/**
 * How far a recording has been written, for a run that goes on after a closed
 * tab. Needs `write`: only someone who may save the text asks.
 *
 * @example
 * const { savedTo, complete } = await getSpeechProgress(userId, itemId)
 */
export async function getSpeechProgress(
  userId: string,
  itemId: string
): Promise<SpeechProgress> {
  await assertItemAccess(userId, itemId, { role: 'write' })
  const [[row], artifact] = await Promise.all([
    prisma.$queryRaw<{ savedTo: number | null; words: number }[]>`
      SELECT MAX(c."tEnd") AS "savedTo",
        COALESCE(SUM(cardinality(string_to_array(c."content", ' '))), 0)::int AS "words"
      FROM "SearchChunk" c
      WHERE c."itemId" = ${itemId} AND c."tStart" IS NOT NULL
    `,
    prisma.derivedArtifact.findUnique({
      where: { itemId_featureId: { itemId, featureId: 'transcribe' } },
      select: { status: true, schemaVersion: true, models: true },
    }),
  ])
  const isCurrent = artifact?.schemaVersion === AI_RESULT_VERSIONS.transcribe
  // Text of an older version isn't continued: the first save replaces it.
  if (!artifact || !isCurrent)
    return { savedTo: null, words: 0, complete: false, files: [] }
  return {
    savedTo: row?.savedTo ?? null,
    words: row?.words ?? 0,
    complete: artifact.status === 'complete',
    files:
      (artifact.models as { file: string }[] | null)?.map(({ file }) => file) ??
      [],
  }
}

/**
 * Saves the next stretch of a recording's text, in the order it is said.
 * `after` is where the text saved so far ends, as the browser knows it: `null`
 * starts a recording, and drops what an earlier version of the model wrote.
 *
 * - A save sent twice returns the rows it made the first time.
 * - Two tabs on one recording can't mix or repeat text: the one whose `after`
 *   is out of date is refused.
 *
 * The passages are searchable by meaning as soon as they have vectors. The
 * item's whole text, which the word search reads, is written again only when it
 * has grown by half and at the end. Doing it on every save would index an
 * hours-long text again each time.
 *
 * @returns The passages' rows, so the caller can embed them.
 * @throws StashlyError FORBIDDEN (403) without write access.
 * @throws StashlyError CONFLICT (409) when the text saved so far doesn't end at `after`.
 * @throws StashlyError INVALID_INPUT (400) for an item with no sound track, or
 *   passages that aren't in order.
 *
 * @example
 * const chunks = await saveSpeech(userId, { itemId, after: 29.6, passages, done: false, madeBy })
 */
export async function saveSpeech(
  userId: string,
  params: {
    itemId: string
    after: number | null
    passages: SpeechPassageInput[]
    /** The recording was heard to its end. */
    done: boolean
    madeBy: MadeBy
  }
): Promise<{ id: string; ord: number; content: string }[]> {
  const { itemId, after, done, madeBy } = params
  await assertItemAccess(userId, itemId, { role: 'write' })
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    select: { category: true },
  })
  if (!item || !SPOKEN_CATEGORIES.has(item.category))
    throw new StashlyError(
      StashlyErrorCode.INVALID_INPUT,
      'Only audio and video files have speech to save.'
    )
  const passages = params.passages
    .map((passage) => ({
      ...passage,
      content: stripNulChars(passage.content).trim(),
    }))
    .filter(({ content }) => content)
  let reached = after ?? 0
  for (const { tStart, tEnd } of passages) {
    if (tStart < reached || tEnd < tStart)
      throw new StashlyError(
        StashlyErrorCode.INVALID_INPUT,
        `Bad time range ${tStart}–${tEnd}.`
      )
    reached = tEnd
  }

  const saved = await prisma
    .$transaction((tx) =>
      writeSpeech(tx, itemId, after, passages, done, madeBy)
    )
    .catch((error: unknown) => {
      // Two saves at once took the same place: the first one stands.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw conflict()
      throw error
    })

  track(
    'speech_saved',
    {
      item_id: itemId,
      passage_count: passages.length,
      text_length: passages.reduce(
        (sum, { content }) => sum + content.length,
        0
      ),
      done,
    },
    { userId }
  )
  return saved
}

async function writeSpeech(
  tx: Prisma.TransactionClient,
  itemId: string,
  after: number | null,
  passages: SpeechPassageInput[],
  done: boolean,
  madeBy: MadeBy
) {
  const spoken = { itemId, tStart: { not: null } }
  const last = await tx.searchChunk.findFirst({
    where: { itemId },
    orderBy: { ord: 'desc' },
    select: { ord: true, charEnd: true, tEnd: true },
  })
  const rowOf = { id: true, ord: true, content: true } as const

  if (last && !sameTime(last.tEnd, after)) {
    // The same save again: its answer was lost on the way.
    const again = passages.length
      ? await tx.searchChunk.findMany({
          where: { itemId, tStart: { gte: passages[0]!.tStart - 0.001 } },
          orderBy: { ord: 'asc' },
          select: { ...rowOf, tStart: true },
        })
      : []
    const isSame =
      again.length === passages.length &&
      again.length > 0 &&
      again.every(
        (row, index) =>
          sameTime(row.tStart, passages[index]!.tStart) &&
          row.content === passages[index]!.content
      )
    if (isSame)
      return again.map(({ id, ord, content }) => ({ id, ord, content }))
    const artifact = await tx.derivedArtifact.findUnique({
      where: { itemId_featureId: { itemId, featureId: 'transcribe' } },
      select: { schemaVersion: true },
    })
    // A recording starts over only when an older version wrote what is there.
    if (after !== null || artifact?.schemaVersion === madeBy.schemaVersion)
      throw conflict()
    await tx.searchChunk.deleteMany({ where: spoken })
    await tx.search.deleteMany({ where: { itemId } })
  }

  const base = last && sameTime(last.tEnd, after) ? last : null
  let ord = base ? base.ord + 1 : 0
  // Offsets count in the whole text, whose passages are a space apart.
  let at = base ? base.charEnd + 1 : 0
  const rows = passages.map(({ content, tStart, tEnd }) => {
    const row = {
      id: toObjectId(getPrefixForModel('SearchChunk')),
      itemId,
      ord: ord++,
      content,
      charStart: at,
      charEnd: at + content.length,
      tStart,
      tEnd,
    }
    at = row.charEnd + 1
    return row
  })
  if (rows.length) {
    await tx.searchChunk.createMany({ data: rows })
    // The text a Tripwire scan read has grown: drop the scan with its findings.
    await tx.sensitiveScan.deleteMany({ where: { itemId } })
    await tx.derivedArtifact.deleteMany({
      where: { itemId, featureId: 'tripwire' },
    })
  }
  await tx.derivedArtifact.upsert(
    artifactUpsert({
      itemId,
      featureId: 'transcribe',
      status: done ? 'complete' : 'partial',
      ...madeByColumns(madeBy),
    })
  )
  await indexWholeText(tx, itemId, at - 1, done)
  return rows.map(({ id, ord, content }) => ({ id, ord, content }))
}

/** Writes the item's whole text for the word search, when it is worth it. */
async function indexWholeText(
  tx: Prisma.TransactionClient,
  itemId: string,
  length: number,
  done: boolean
) {
  if (length <= 0) return
  const [indexed] = await tx.$queryRaw<{ length: number }[]>`
    SELECT COALESCE(length("content"), 0)::int AS "length" FROM "Search" WHERE "itemId" = ${itemId}
  `
  const before = indexed?.length ?? 0
  if (before >= length || (!done && length < before * REINDEX_GROWTH)) return
  // The column has no zone and the session's is local, as in setSearchChunkVectors.
  await tx.$executeRaw`
    INSERT INTO "Search" ("id", "itemId", "content", "updatedAt")
    SELECT ${toObjectId(getPrefixForModel('Search'))}, ${itemId},
      string_agg(c."content", ' ' ORDER BY c."ord"), (now() AT TIME ZONE 'UTC')
    FROM "SearchChunk" c WHERE c."itemId" = ${itemId} AND c."tStart" IS NOT NULL
    ON CONFLICT ("itemId") DO UPDATE
      SET "content" = EXCLUDED."content", "updatedAt" = EXCLUDED."updatedAt"
  `
}
