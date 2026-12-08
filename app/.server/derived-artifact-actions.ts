/**
 * `DerivedArtifact`: one row per item and AI feature, saying that the feature
 * ran and which model files made the result
 * (prisma/models/derived-artifact.prisma).
 *
 * Captions, OCR pages and Tripwire scans write their row in the transaction
 * that saves the result (`artifactUpsert`). `recordAiResult` is for what the
 * browser finishes by itself: objects it put in S3, and the end of an OCR run.
 */
import type { MadeBy, RecordedFeatureId } from '@/ai/results'
import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import { assertItemAccess } from '@/services/permission-actions'
import { track } from '@/services/vinktar'
import { StashlyError, StashlyErrorCode } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { depthColorKey, depthMapKey } from '@/utils/depth-map'
import { narrationAudioKey, narrationMetaKey } from '@/utils/narration'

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
