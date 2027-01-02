/**
 * What an AI feature says about a result it saved: its output version and the
 * model files that ran. The server keeps it as the item's `DerivedArtifact`
 * row (`derived-artifact-actions.ts`), so a result can be traced to a pinned
 * file (CLAUDE.md, Data Honesty).
 */
import type { AiBackend, AiDtype, AiModelSpec } from './models'
import { SERVER_WRITE_RETRY, retryAsync } from './retry'

/**
 * Each feature's output version. Raise one when the feature's results change
 * enough that older ones should be made again. Tripwire's is
 * `SENSITIVE_DETECTORS_VERSION`.
 */
export const AI_RESULT_VERSIONS = { caption: 1, ocr: 1, parallax: 1, echo: 1, earmark: 1, transcribe: 1 } as const

/** Most waiting files listed per feature in Settings. A full list is shown as "5,000+". */
export const AI_BACKFILL_LIST_LIMIT = 5_000

export type RecordedFeatureId = keyof typeof AI_RESULT_VERSIONS

/** One weight file that ran. */
export interface AiModelUse {
  repo: string
  /**
   * A Hugging Face commit, or the npm release of Tesseract's language data.
   * Null in Tesseract results recorded before that data was pinned.
   */
  revision: string | null
  file: string
  /** Null for Tesseract, which doesn't name one. */
  dtype: AiDtype | null
  backend: AiBackend
}

export interface MadeBy {
  schemaVersion: number
  models: AiModelUse[]
}

/** The weight files among `files`, as run. Configs and vocabularies are left out. */
export function modelUse(files: readonly AiModelSpec[]): AiModelUse[] {
  return files
    .filter((file) => file.dtype !== null)
    .map(({ repo, revision, file, dtype, backend }) => ({ repo, revision, file, dtype, backend }))
}

/** @example madeBy('caption', modelUse(CAPTION_MODEL.variants[0]!)) */
export function madeBy(featureId: RecordedFeatureId, models: AiModelUse[]): MadeBy {
  return { schemaVersion: AI_RESULT_VERSIONS[featureId], models }
}

export interface RecordResultInput {
  itemId: string
  featureId: RecordedFeatureId
  models: AiModelUse[]
  /** Objects this result saved in the bucket of the item's file. */
  s3Keys?: string[]
}

/**
 * POST /api/items `record_ai_result`: records a finished result whose save
 * doesn't record itself (objects put straight to S3, the end of an OCR run).
 * A plain `fetch`, so no loader re-runs. Retried.
 *
 * Never throws: the result is already saved, and without a row it only counts
 * as not recorded.
 */
export async function recordResult(
  { itemId, featureId, models, s3Keys = [] }: RecordResultInput,
  signal?: AbortSignal
): Promise<void> {
  const body = new FormData()
  body.append('intent', 'record_ai_result')
  body.append('itemId', itemId)
  body.append('featureId', featureId)
  body.append('madeBy', JSON.stringify(madeBy(featureId, models)))
  body.append('s3Keys', JSON.stringify(s3Keys))
  try {
    await retryAsync(
      async () => {
        const res = await fetch('/api/items', { method: 'POST', body, signal })
        if (!res.ok) throw new Error(`record ${featureId} result failed: ${res.status}`)
      },
      { ...SERVER_WRITE_RETRY, signal }
    )
  } catch (error) {
    if (!signal?.aborted) console.warn(`[ai] ${featureId} result not recorded`, itemId, error)
  }
}
