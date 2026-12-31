/**
 * One Space's vectors: the `SpaceVector` rows the browser makes from passages,
 * photos and video frames, and the search over them
 * (prisma/models/space-vector.prisma, docs/one-space-plan.md).
 *
 * The browser makes every vector; the server only stores and compares them.
 * `vector` is an Unsupported column, so writes and searches are raw SQL.
 */
import { Prisma, type SpaceKind } from '@/prisma/client'
import { prisma } from '@/services/db'
import { assertItemAccess, inOwnDriveSql } from '@/services/permission-actions'
import { StashlyError, StashlyErrorCode } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { toVectorLiteral } from '@/utils/search-query'
import {
  SPACE_MAX_RESULTS,
  SPACE_MAX_VECTORS_PER_SAVE,
  SPACE_PENDING_LIMIT,
  SPACE_VECTOR_DIM,
  type SpaceScoreSpread,
} from '@/utils/space'

/** One batch of an item's vectors, all of one kind. */
export type SpaceVectorBatch =
  | { kind: 'text'; vectors: { chunkId: string; vector: number[] }[] }
  | { kind: 'text_en'; vectors: { chunkId: string; vector: number[] }[] }
  | { kind: 'photo'; vectors: { vector: number[] }[] }
  | {
      kind: 'frame'
      /** `ord` counts the file's frames from 0, `tStart` is the frame's second. */
      vectors: { ord: number; tStart: number; vector: number[] }[]
    }

/** A file found by one kind of vector, with the row that was closest. */
export interface SpaceMatch {
  itemId: string
  /** Cosine similarity. Comparable only within one kind and one model. */
  score: number
  ord: number
  /** The passage, for `text` and `text_en`. */
  chunkId: string | null
  /** The second in the video, for `frame`. */
  tStart: number | null
}

const invalid = (message: string) =>
  new StashlyError(StashlyErrorCode.INVALID_INPUT, message)

function vectorLiteral(vector: unknown): string {
  let literal: string
  try {
    literal = toVectorLiteral(vector, SPACE_VECTOR_DIM)
  } catch (e) {
    throw invalid((e as Error).message)
  }
  // A cosine with it is NaN, which would sort among the results.
  if ((vector as number[]).every((x) => x === 0))
    throw invalid('Vector is all zeros.')
  return literal
}

/**
 * Saves one batch of an item's vectors. A batch adds to the rows already there
 * and rewrites the ones it repeats (one row per item, kind and place), so it
 * can be sent again. The first batch of a new run passes `replace` to drop the
 * item's earlier rows of that kind in the same transaction.
 *
 * A passage's place comes from its `SearchChunk`. A vector whose passage is
 * gone, because the file's text was written again meanwhile, or belongs to
 * another item, isn't stored: `saved` counts only what was.
 *
 * Needs `write` on the item, like every other index write.
 *
 * @throws StashlyError FORBIDDEN (403) without write access.
 * @throws StashlyError INVALID_INPUT (400) for a photo of a file that isn't an
 *   image, a frame of one that isn't a video, a batch that is too large or
 *   names one place twice, or a vector that isn't 768 finite numbers.
 *
 * @example
 * await saveSpaceVectors(userId, { itemId, model, kind: 'text', vectors: [{ chunkId, vector }] })
 */
export async function saveSpaceVectors(
  userId: string,
  params: {
    itemId: string
    model: string
    replace?: boolean
  } & SpaceVectorBatch
): Promise<{ saved: number }> {
  const { itemId, model, replace = false } = params
  await assertItemAccess(userId, itemId, { role: 'write' })

  if (!model.trim()) throw invalid('Name the model that made the vectors.')
  if (params.vectors.length > SPACE_MAX_VECTORS_PER_SAVE) {
    throw invalid(
      `At most ${SPACE_MAX_VECTORS_PER_SAVE} vectors per save, got ${params.vectors.length}.`
    )
  }
  if (params.kind === 'photo' || params.kind === 'frame') {
    const item = await prisma.item.findUnique({
      where: { id: itemId },
      select: { category: true },
    })
    if (item?.category !== (params.kind === 'photo' ? 'image' : 'video')) {
      throw invalid(
        params.kind === 'photo'
          ? 'Only an image has a photo.'
          : 'Only a video has frames.'
      )
    }
  }

  const ids = params.vectors.map(() =>
    toObjectId(getPrefixForModel('SpaceVector'))
  )
  const literals = params.vectors.map(({ vector }) => vectorLiteral(vector))
  // ON CONFLICT can't update the same row twice in one statement.
  const assertDistinct = (places: (string | number)[]) => {
    if (new Set(places).size !== places.length)
      throw invalid('Two vectors for the same place.')
  }

  // One statement for the batch, `unnest` zipping the arrays server-side.
  // `createdAt` is written as UTC wall time because the column has no zone and
  // the session's is local.
  let insert
  if (params.kind === 'text' || params.kind === 'text_en') {
    const chunkIds = params.vectors.map(({ chunkId }) => chunkId)
    assertDistinct(chunkIds)
    insert = prisma.$executeRaw`
      INSERT INTO "SpaceVector" ("id", "itemId", "kind", "ord", "chunkId", "model", "vector", "createdAt")
      SELECT v.id, c."itemId", ${params.kind}::"SpaceKind", c."ord", c."id", ${model}, v.vec::vector, (now() AT TIME ZONE 'UTC')
      FROM unnest(${ids}::text[], ${chunkIds}::text[], ${literals}::text[]) AS v(id, chunk_id, vec)
      JOIN "SearchChunk" c ON c."id" = v.chunk_id AND c."itemId" = ${itemId}
      ON CONFLICT ("itemId", "kind", "ord") DO UPDATE
        SET "chunkId" = EXCLUDED."chunkId", "model" = EXCLUDED."model",
            "vector" = EXCLUDED."vector", "createdAt" = EXCLUDED."createdAt"
    `
  } else {
    const places =
      params.kind === 'photo'
        ? params.vectors.map(() => ({ ord: 0, tStart: null }))
        : params.vectors.map(({ ord, tStart }) => ({ ord, tStart }))
    for (const { ord, tStart } of places) {
      if (!Number.isInteger(ord) || ord < 0)
        throw invalid(`Bad frame number ${ord}.`)
      if (tStart !== null && (!Number.isFinite(tStart) || tStart < 0))
        throw invalid(`Bad time ${tStart}.`)
    }
    const ords = places.map(({ ord }) => ord)
    const starts = places.map(({ tStart }) => tStart)
    assertDistinct(ords)
    insert = prisma.$executeRaw`
      INSERT INTO "SpaceVector" ("id", "itemId", "kind", "ord", "tStart", "model", "vector", "createdAt")
      SELECT v.id, ${itemId}, ${params.kind}::"SpaceKind", v.ord, v.t_start, ${model}, v.vec::vector, (now() AT TIME ZONE 'UTC')
      FROM unnest(${ids}::text[], ${ords}::int[], ${starts}::float8[], ${literals}::text[]) AS v(id, ord, t_start, vec)
      ON CONFLICT ("itemId", "kind", "ord") DO UPDATE
        SET "tStart" = EXCLUDED."tStart", "model" = EXCLUDED."model",
            "vector" = EXCLUDED."vector", "createdAt" = EXCLUDED."createdAt"
    `
  }

  if (!replace) return { saved: await insert }
  const [, saved] = await prisma.$transaction([
    prisma.spaceVector.deleteMany({ where: { itemId, kind: params.kind } }),
    insert,
  ])
  return { saved }
}

/** A file with passages the model hasn't read yet, and the next of them. */
export interface PendingSpaceText {
  itemId: string
  chunks: { id: string; content: string }[]
}

/** The vector `model` made of passage `c`. */
const readBy = (model: string) =>
  Prisma.sql`v."chunkId" = c."id" AND v."kind" = 'text' AND v."model" = ${model}`

/** The passages of the files in the user's own drive, in normal status. */
const ownPassages = (ownerId: string) => Prisma.sql`
  "SearchChunk" c
  JOIN "Item" i ON i."id" = c."itemId" AND ${inOwnDriveSql(ownerId)} AND i."status" = 'normal'`

/** Those of them that have no vector from `model`. */
const unreadPassages = (ownerId: string, model: string) => Prisma.sql`
  FROM ${ownPassages(ownerId)}
  WHERE NOT EXISTS (SELECT 1 FROM "SpaceVector" v WHERE ${readBy(model)})`

/**
 * What the browser reads next: up to {@link SPACE_PENDING_LIMIT} passages of
 * one file, the newest file first. Null when the drive is done. One file at a
 * time, because a save is for one file.
 *
 * @example
 * const next = await findPendingSpaceText(userId, SPACE_TEXT_MODEL_ID)
 */
export async function findPendingSpaceText(
  ownerId: string,
  model: string
): Promise<PendingSpaceText | null> {
  const unread = unreadPassages(ownerId, model)
  const rows = await prisma.$queryRaw<{ id: string; itemId: string; content: string }[]>`
    WITH "next" AS (SELECT i."id" ${unread} ORDER BY i."createdAt" DESC, i."id" LIMIT 1)
    SELECT c."id", c."itemId", c."content" ${unread}
      AND c."itemId" = (SELECT "id" FROM "next")
    ORDER BY c."ord"
    LIMIT ${SPACE_PENDING_LIMIT}
  `
  if (rows.length === 0) return null
  return { itemId: rows[0]!.itemId, chunks: rows.map(({ id, content }) => ({ id, content })) }
}

/**
 * Whether a search may use the model instead of the old one. A search loads one
 * text model, never two, so the answer is for the whole drive:
 *
 * - **The first time, only when all its text has been read.** The text that was
 *   there when the model made its first vector must be done.
 * - **After that, new text doesn't send the drive back** to the old model. A new
 *   file, or one whose text was written again, is found by its words until it is
 *   read, unless more files wait than have been read.
 *
 * False for a drive without text. Text that isn't new but shows up later, like a
 * file that was in the trash all along, still has to be read first.
 */
export async function isSpaceTextReady(ownerId: string, model: string): Promise<boolean> {
  const [row] = await prisma.$queryRaw<{ ready: boolean }[]>`
    WITH "file" AS (
      SELECT count(*) = count(v."id") AS "read",
        min(v."createdAt") AS "firstRead",
        min(c."createdAt") FILTER (WHERE v."id" IS NULL) AS "waitsSince"
      FROM ${ownPassages(ownerId)}
      LEFT JOIN "SpaceVector" v ON ${readBy(model)}
      GROUP BY c."itemId"
    )
    SELECT count(*) FILTER (WHERE "read") > 0
      AND count(*) FILTER (WHERE "read") >= count(*) FILTER (WHERE NOT "read")
      AND COALESCE(min("waitsSince") >= min("firstRead"), true) AS "ready"
    FROM "file"
  `
  return row!.ready
}

/**
 * The user's files closest to a vector, by one kind of vector, best first and
 * each file once, with the usual score of all the files compared (a match is a
 * file that stands out from it, `spaceMinScore`). Only files in the
 * user's own drive, in normal status, are searched, as in `searchItemsHybrid`.
 *
 * It compares every vector of the drive instead of asking the HNSW index. The
 * index holds all drives together and is filtered by owner afterwards, so other
 * people's closer files push a small drive's out: measured on 21 made-up
 * drives, one with 60 passages got none back. `MATERIALIZED` keeps the planner
 * from choosing the index. Measured 27 Dec 2026: about 55 ms for 10,000
 * vectors, 210–470 ms for 50,000.
 *
 * @param params.within - A further condition on `i`, the file, starting with
 *   `AND`, such as the search's folder.
 * @throws StashlyError INVALID_INPUT (400) for a vector that isn't 768 finite numbers.
 *
 * @example
 * const { matches } = await searchSpace(userId, { vector, kind: 'photo', model, take: 20 })
 */
export async function searchSpace(
  ownerId: string,
  params: {
    vector: unknown
    kind: SpaceKind
    model: string
    take?: number
    within?: Prisma.Sql
  }
): Promise<{ matches: SpaceMatch[]; spread: SpaceScoreSpread }> {
  const { kind, model, take = 20, within = Prisma.empty } = params
  const literal = vectorLiteral(params.vector)
  const limit = Math.min(Math.max(1, Math.trunc(take)), SPACE_MAX_RESULTS)

  const rows = await prisma.$queryRaw<
    (Omit<SpaceMatch, 'score'> & {
      distance: number
      files: number
      mean: number
      deviation: number
    })[]
  >`
    WITH mine AS MATERIALIZED (
      SELECT s."itemId", s."ord", s."chunkId", s."tStart", s."vector" <=> ${literal}::vector AS "distance"
      FROM "Item" i
      JOIN "SpaceVector" s ON s."itemId" = i."id"
      WHERE ${inOwnDriveSql(ownerId)} AND i."status" = 'normal'
        AND s."kind" = ${kind}::"SpaceKind" AND s."model" = ${model}
        ${within}
    ),
    best AS (
      SELECT DISTINCT ON ("itemId") * FROM mine ORDER BY "itemId", "distance", "ord"
    )
    -- The windows run before LIMIT, so they cover every file compared.
    SELECT *, (count(*) OVER ())::int AS "files",
      avg("distance") OVER () AS "mean", stddev_pop("distance") OVER () AS "deviation"
    FROM best ORDER BY "distance", "itemId" LIMIT ${limit}
  `
  const [first] = rows
  return {
    matches: rows.map(({ itemId, ord, chunkId, tStart, distance }) => ({
      itemId,
      ord,
      chunkId,
      tStart,
      score: 1 - distance,
    })),
    spread: first
      ? { files: first.files, mean: 1 - first.mean, deviation: first.deviation }
      : { files: 0, mean: 0, deviation: 0 },
  }
}
