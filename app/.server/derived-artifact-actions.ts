/**
 * `DerivedArtifact`: one row per item and AI feature, saying that the feature
 * ran and which model files made the result
 * (prisma/models/derived-artifact.prisma).
 *
 * Captions, OCR pages and Tripwire scans write their row in the transaction
 * that saves the result (`artifactUpsert`). `recordAiResult` is for what the
 * browser finishes by itself: objects it put in S3, and the end of an OCR run.
 * `findAiBackfillCandidate` finds the files that have no row yet.
 */
import { AI_BACKFILL_LIST_LIMIT, AI_RESULT_VERSIONS, type MadeBy, type RecordedFeatureId } from '@/ai/results'
import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import { assertItemAccess } from '@/services/permission-actions'
import { getPresignedUrl } from '@/services/s3'
import { track } from '@/services/vinktar'
import type { AiBackfillCandidate, AiBackfillFeatureId, AiBackfillWaiting } from '@/types/api.types'
import { StashlyError, StashlyErrorCode } from '@/utils/api.errors'
import { CAPTIONABLE_TYPES } from '@/utils/caption-text'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { depthColorKey, depthMapKey } from '@/utils/depth-map'
import { narrationAudioKey, narrationMetaKey } from '@/utils/narration'
import { SENSITIVE_DETECTORS_VERSION } from '@/utils/sensitive-detectors'

export interface ArtifactInput {
  itemId: string
  featureId: RecordedFeatureId | 'tripwire'
  status: 'complete' | 'partial'
  schemaVersion: number
  /** Null when the caller didn't say which files ran; `[]` when no model did. */
  models: Prisma.InputJsonArray | null
  s3Keys?: string[]
}

/**
 * The upsert that records a result, replacing the feature's earlier row. No
 * access check: the caller has made it.
 *
 * @example
 * await tx.derivedArtifact.upsert(artifactUpsert({ itemId, featureId: 'caption', status: 'complete', schemaVersion: 1, models }))
 */
export function artifactUpsert({ itemId, featureId, ...input }: ArtifactInput) {
  const row = {
    status: input.status,
    schemaVersion: input.schemaVersion,
    models: input.models ?? Prisma.DbNull,
    s3Keys: input.s3Keys ?? [],
    createdAt: new Date(),
  }
  return {
    where: { itemId_featureId: { itemId, featureId } },
    create: { id: toObjectId(getPrefixForModel('DerivedArtifact')), itemId, featureId, ...row },
    update: row,
  } satisfies Prisma.DerivedArtifactUpsertArgs
}

/** `MadeBy` as the row's columns. A save that came without it is version 1 with no files recorded. */
export function madeByColumns(madeBy: MadeBy | undefined) {
  return {
    schemaVersion: madeBy?.schemaVersion ?? 1,
    models: madeBy ? madeBy.models.map((model) => ({ ...model })) : null,
  }
}

/** The objects a feature may save for an item. */
const OBJECT_KEYS: Partial<Record<RecordedFeatureId, (itemId: string) => string[]>> = {
  parallax: (itemId) => [depthMapKey(itemId), depthColorKey(itemId)],
  echo: (itemId) => [narrationAudioKey(itemId), narrationMetaKey(itemId)],
}

/**
 * Records a result the browser finished, as `complete`. Needs `write` on the
 * item, like saving the result itself.
 *
 * @throws StashlyError FORBIDDEN (403) without write access.
 * @throws StashlyError INVALID_INPUT (400) for a key that isn't one of this
 *   feature's objects for this item.
 *
 * @example
 * await recordAiResult(userId, { itemId, featureId: 'echo', madeBy, s3Keys: [narrationAudioKey(itemId)] })
 */
export async function recordAiResult(
  userId: string,
  input: { itemId: string; featureId: RecordedFeatureId; madeBy: MadeBy; s3Keys: string[] }
): Promise<void> {
  const { itemId, featureId, madeBy, s3Keys } = input
  await assertItemAccess(userId, itemId, { role: 'write' })
  const allowed = OBJECT_KEYS[featureId]?.(itemId) ?? []
  if (s3Keys.some((key) => !allowed.includes(key))) {
    throw new StashlyError(StashlyErrorCode.INVALID_INPUT, `Not an object of this ${featureId} result.`)
  }
  await prisma.derivedArtifact.upsert(
    artifactUpsert({ itemId, featureId, status: 'complete', ...madeByColumns(madeBy), s3Keys })
  )
  track(
    'ai_result_recorded',
    {
      item_id: itemId,
      feature: featureId,
      schema_version: madeBy.schemaVersion,
      model_file_count: madeBy.models.length,
      used_gpu: madeBy.models.some((model) => model.backend === 'webgpu'),
      object_count: s3Keys.length,
    },
    { userId }
  )
}

/** Largest file handed to the backfill: the browser holds all of it in memory. */
export const AI_BACKFILL_MAX_BYTES = 50 * 1024 * 1024

/** How old a file must be: the tab that uploaded it may still be working on it. */
export const AI_BACKFILL_MIN_AGE_MS = 60 * 60 * 1000

/** What each feature still has to do, besides having no current result. */
const BACKFILL_WORK: Record<AiBackfillFeatureId, { version: number; where: Prisma.ItemWhereInput }> = {
  caption: {
    version: AI_RESULT_VERSIONS.caption,
    where: {
      size: { gt: 0, lte: AI_BACKFILL_MAX_BYTES },
      file: { is: { mimeType: { in: CAPTIONABLE_TYPES } } },
      OR: [{ description: null }, { description: '' }],
    },
  },
  // Only PDFs with no indexed text at all: OCR adds pages, so it would repeat
  // text that is already there.
  ocr: {
    version: AI_RESULT_VERSIONS.ocr,
    where: {
      size: { gt: 0, lte: AI_BACKFILL_MAX_BYTES },
      file: { is: { mimeType: 'application/pdf' } },
      searchChunks: { none: {} },
    },
  },
  tripwire: {
    version: SENSITIVE_DETECTORS_VERSION,
    where: {
      category: { notIn: ['image', 'video', 'audio'] },
      file: { isNot: null },
      searchChunks: { some: {} },
    },
  },
  // Audio and video of any size: the browser streams the sound with ranged
  // reads instead of holding the file (`app/workers/earmark.worker.ts`).
  earmark: {
    version: AI_RESULT_VERSIONS.earmark,
    where: {
      size: { gt: 0 },
      category: { in: ['audio', 'video'] },
      file: { isNot: null },
    },
  },
}

/** The owner's files a feature has no current result for. A partial result counts as none. */
function backfillWhere(ownerId: string, featureId: AiBackfillFeatureId): Prisma.ItemWhereInput {
  const { version, where } = BACKFILL_WORK[featureId]
  return {
    ...where,
    ownerId,
    status: 'normal',
    type: 'file',
    createdAt: { lt: new Date(Date.now() - AI_BACKFILL_MIN_AGE_MS) },
    derivedArtifacts: {
      none: { featureId, schemaVersion: { gte: version }, status: { not: 'partial' } },
    },
  }
}

/**
 * The ids of every file each feature still has to do, at most
 * {@link AI_BACKFILL_LIST_LIMIT} each. Ids rather than counts, because only the
 * browser knows which of them it has tried already.
 *
 * @example
 * const { caption } = await listAiBackfill(userId)
 */
export async function listAiBackfill(ownerId: string): Promise<AiBackfillWaiting> {
  const ids = async (featureId: AiBackfillFeatureId) =>
    (
      await prisma.item.findMany({
        where: backfillWhere(ownerId, featureId),
        select: { id: true },
        take: AI_BACKFILL_LIST_LIMIT,
      })
    ).map(({ id }) => id)
  const [caption, ocr, tripwire, earmark] = await Promise.all([
    ids('caption'),
    ids('ocr'),
    ids('tripwire'),
    ids('earmark'),
  ])
  return { caption, ocr, tripwire, earmark }
}

/**
 * The caller's next file that a feature has no current result for, by id after
 * `afterId`. The database half of
 * {@link findAiBackfillCandidate}, kept apart so it runs without storage
 * credentials.
 */
export async function findAiBackfillRow(ownerId: string, featureId: AiBackfillFeatureId, afterId?: string) {
  return prisma.item.findFirst({
    where: { ...backfillWhere(ownerId, featureId), ...(afterId ? { id: { gt: afterId } } : {}) },
    orderBy: { id: 'asc' },
    select: { id: true, name: true, file: { select: { bucket: true, key: true, mimeType: true } } },
  })
}

/**
 * {@link findAiBackfillRow} with a 10-minute signed GET. One file per call,
 * because the browser may wait a long time for a quiet moment between two.
 *
 * @returns Null when nothing is left after `afterId`.
 *
 * @example
 * const next = await findAiBackfillCandidate(userId, 'caption', previous?.id)
 */
export async function findAiBackfillCandidate(
  ownerId: string,
  featureId: AiBackfillFeatureId,
  afterId?: string
): Promise<AiBackfillCandidate | null> {
  const row = await findAiBackfillRow(ownerId, featureId, afterId)
  if (!row?.file) return null
  const { bucket, key, mimeType } = row.file
  return {
    id: row.id,
    name: row.name,
    mimeType: mimeType ?? '',
    url: bucket && key ? await getPresignedUrl(bucket, 'get', key, 600) : null,
  }
}
