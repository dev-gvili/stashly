/**
 * Earmark's sound index: the `AudioMoment` rows the browser writes for audio
 * and video files, and the sound search over them
 * (prisma/models/audio-moment.prisma, docs/local-ai-features.md).
 *
 * The browser makes both kinds of vector with CLAP: audio vectors for stretches
 * of a file's sound track when it indexes the file, and a text vector for the
 * words of a sound search. The server only stores and compares them.
 * `vector` is an Unsupported column, so writes and reads are raw SQL.
 */
import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import { assertItemAccess, inOwnDriveSql } from '@/services/permission-actions'
import { searchResultSelect } from '@/services/search-actions'
import { getAiPreferences } from '@/services/settings-actions'
import { signThumbnails } from '@/services/thumbnail-actions'
import { track } from '@/services/vinktar'
import type { SoundMatch } from '@/types/stash.types'
import { StashlyError, StashlyErrorCode } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import {
  EARMARK_MAX_MOMENTS_PER_SAVE,
  EARMARK_MIN_SCORE,
  EARMARK_MOMENTS_PER_FILE,
  EARMARK_SEARCH_DEPTH,
  EARMARK_VECTOR_DIM,
} from '@/utils/earmark'
import { toVectorLiteral } from '@/utils/search-query'

/** One stretch of a sound track and its CLAP audio vector. */
export interface AudioMomentInput {
  /** Seconds into the sound track. */
  tStart: number
  tEnd: number
  vector: number[]
}

/** Item categories that have a sound track. */
const SOUND_CATEGORIES = new Set(['audio', 'video'])

/** `toVectorLiteral` with its plain error turned into a 400. */
function vectorLiteral(vector: unknown): string {
  try {
    return toVectorLiteral(vector, EARMARK_VECTOR_DIM)
  } catch (e) {
    throw new StashlyError(StashlyErrorCode.INVALID_INPUT, (e as Error).message)
  }
}

/**
 * Saves one batch of an item's moments. The browser indexes a file in
 * batches, so a batch adds to the rows already there; the first batch of a new
 * run passes `replace` to drop the previous run's rows in the same
 * transaction. A retried batch rewrites its rows rather than adding them again
 * (one row per item and `tStart`).
 *
 * Needs `write` on the item, like every other index write. Only audio and
 * video items have a sound track to index.
 *
 * @throws StashlyError FORBIDDEN (403) without write access.
 * @throws StashlyError INVALID_INPUT (400) for an item with no sound track, a
 *   batch that is too large, a bad time range, two moments with the same
 *   start, or a vector that isn't 512 finite numbers.
 *
 * @example
 * await saveAudioMoments(userId, { itemId, moments: [{ tStart: 0, tEnd: 10, vector }], replace: true })
 */
export async function saveAudioMoments(
  userId: string,
  params: { itemId: string; moments: AudioMomentInput[]; replace?: boolean }
): Promise<{ saved: number }> {
  const { itemId, moments, replace = false } = params
  await assertItemAccess(userId, itemId, { role: 'write' })

  const item = await prisma.item.findUnique({
    where: { id: itemId },
    select: { category: true },
  })
  if (!item || !SOUND_CATEGORIES.has(item.category)) {
    throw new StashlyError(
      StashlyErrorCode.INVALID_INPUT,
      'Only audio and video files have sound to index.'
    )
  }
  if (moments.length > EARMARK_MAX_MOMENTS_PER_SAVE) {
    throw new StashlyError(
      StashlyErrorCode.INVALID_INPUT,
      `At most ${EARMARK_MAX_MOMENTS_PER_SAVE} moments per save, got ${moments.length}.`
    )
  }

  const ids: string[] = []
  const starts: number[] = []
  const ends: number[] = []
  const literals: string[] = []
  const seen = new Set<number>()
  for (const { tStart, tEnd, vector } of moments) {
    if (
      !Number.isFinite(tStart) ||
      !Number.isFinite(tEnd) ||
      tStart < 0 ||
      tEnd <= tStart
    ) {
      throw new StashlyError(
        StashlyErrorCode.INVALID_INPUT,
        `Bad time range ${tStart}–${tEnd}.`
      )
    }
    // ON CONFLICT can't update the same row twice in one statement.
    if (seen.has(tStart)) {
      throw new StashlyError(
        StashlyErrorCode.INVALID_INPUT,
        `Two moments start at ${tStart}.`
      )
    }
    seen.add(tStart)
    ids.push(toObjectId(getPrefixForModel('AudioMoment')))
    starts.push(tStart)
    ends.push(tEnd)
    literals.push(vectorLiteral(vector))
  }

  // One statement for the batch: `unnest` zips the arrays server-side, as
  // `setSearchChunkVectors` does. `createdAt` is written as UTC wall time
  // because the column has no zone and the session's is local.
  const insert = prisma.$executeRaw`
    INSERT INTO "AudioMoment" ("id", "itemId", "tStart", "tEnd", "vector", "createdAt")
    SELECT v.id, ${itemId}, v.t_start, v.t_end, v.vec::vector, (now() AT TIME ZONE 'UTC')
    FROM unnest(${ids}::text[], ${starts}::float8[], ${ends}::float8[], ${literals}::text[])
      AS v(id, t_start, t_end, vec)
    ON CONFLICT ("itemId", "tStart") DO UPDATE
      SET "tEnd" = EXCLUDED."tEnd", "vector" = EXCLUDED."vector", "createdAt" = EXCLUDED."createdAt"
  `
  const saved = replace
    ? (
        await prisma.$transaction([
          prisma.audioMoment.deleteMany({ where: { itemId } }),
          insert,
        ])
      )[1]
    : await insert

  track(
    'audio_moments_saved',
    {
      item_id: itemId,
      moment_count: moments.length,
      saved_count: saved,
      replaced: replace,
    },
    { userId }
  )
  return { saved }
}

/**
 * Whether the search page should also search by sound: the user turned
 * Sound search on, and at least one of their files has been indexed. Without
 * an index there is nothing to find, so the browser doesn't download the CLAP
 * text model to look.
 *
 * @example
 * const soundSearch = await canSearchSounds(session.user.id)
 */
export async function canSearchSounds(ownerId: string): Promise<boolean> {
  const { soundSearch } = await getAiPreferences(ownerId)
  if (!soundSearch) return false
  const [row] = await prisma.$queryRaw<{ indexed: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "AudioMoment" m
      JOIN "Item" i ON i."id" = m."itemId"
      WHERE ${inOwnDriveSql(ownerId)} AND i."status" = 'normal'
    ) AS "indexed"
  `
  return row?.indexed ?? false
}

/**
 * Files whose sound is closest to a CLAP text vector, each with its closest
 * stretches. Only the user's own items in normal status are searched, as in
 * the semantic half of `searchItemsHybrid`.
 *
 * Scores are cosine similarities, `1 - (vector <=> query)`. Moments under
 * `minScore` (`EARMARK_MIN_SCORE` by default) are dropped, so a file with no
 * moment that sounds like the words isn't returned at all: sound search runs
 * on every search, and most queries aren't about sounds.
 *
 * The nearest-neighbour query keeps the bare `ORDER BY … LIMIT` shape HNSW
 * answers. HNSW returns at most `hnsw.ef_search` rows (40 by default), so the
 * transaction raises it to the depth read.
 *
 * @throws StashlyError INVALID_INPUT (400) for a vector that isn't 512 finite numbers.
 *
 * @example
 * const { items } = await searchSounds(userId, { vector: textVector, take: 20 })
 */
export async function searchSounds(
  ownerId: string,
  params: { vector: unknown; take?: number; momentsPerFile?: number; minScore?: number }
): Promise<{ items: SoundMatch[] }> {
  const {
    take = 20,
    momentsPerFile = EARMARK_MOMENTS_PER_FILE,
    minScore = EARMARK_MIN_SCORE,
  } = params
  const literal = vectorLiteral(params.vector)
  const startedAt = performance.now()

  const rows = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('hnsw.ef_search', ${String(EARMARK_SEARCH_DEPTH)}, true)`
    return tx.$queryRaw<
      { itemId: string; tStart: number; tEnd: number; distance: number }[]
    >`
      SELECT m."itemId", m."tStart", m."tEnd", m."vector" <=> ${literal}::vector AS "distance"
      FROM "AudioMoment" m
      JOIN "Item" i ON i."id" = m."itemId"
      WHERE ${inOwnDriveSql(ownerId)} AND i."status" = 'normal'
      ORDER BY m."vector" <=> ${literal}::vector
      LIMIT ${EARMARK_SEARCH_DEPTH}
    `
  })

  // Rows arrive nearest first, so a file's first row is its best moment and
  // files come out in order of their best moment.
  const byItem = new Map<string, Omit<SoundMatch, 'item' | 'indexedSeconds'>>()
  for (const row of rows) {
    const score = 1 - row.distance
    // Nearest first, so every row after this one scores lower still.
    if (score < minScore) break
    let match = byItem.get(row.itemId)
    if (!match) {
      match = { itemId: row.itemId, score, moments: [] }
      byItem.set(row.itemId, match)
    }
    if (match.moments.length < momentsPerFile) {
      match.moments.push({ tStart: row.tStart, tEnd: row.tEnd, score })
    }
  }
  const best = [...byItem.values()].slice(0, take)

  // The result cards are the search page's cards, so each file comes with the
  // same item shape and signed thumbnails `searchItemsHybrid` returns. Read
  // with the same owner and status filter: an item trashed between the two
  // queries drops out rather than showing.
  const found = await prisma.item.findMany({
    where: { id: { in: best.map((match) => match.itemId) }, drive: { ownerId }, status: 'normal' },
    select: searchResultSelect,
  })
  const byId = new Map((await signThumbnails(found)).map((item) => [item.id, item]))
  // How far each file's index reaches, so the card can place its moments on
  // the sound track. Read from the moments themselves rather than the media
  // facets: it is exactly the stretch that was indexed.
  const spans = found.length
    ? await prisma.$queryRaw<{ itemId: string; seconds: number }[]>`
        SELECT "itemId", max("tEnd") AS "seconds"
        FROM "AudioMoment"
        WHERE "itemId" IN (${Prisma.join(found.map((item) => item.id))})
        GROUP BY "itemId"
      `
    : []
  const seconds = new Map(spans.map((row) => [row.itemId, row.seconds]))
  const items = best.flatMap((match) => {
    const item = byId.get(match.itemId)
    return item ? [{ ...match, indexedSeconds: seconds.get(match.itemId) ?? 0, item }] : []
  })

  track(
    'sound_search_ran',
    {
      moment_rows: rows.length,
      file_count: items.length,
      best_score: items[0]?.score ?? null,
      duration_ms: Math.round(performance.now() - startedAt),
    },
    { userId: ownerId }
  )
  return { items }
}
