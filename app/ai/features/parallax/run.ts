import type { AiPriority } from '@/workers/ai-queue'
import type { DepthResult } from '@/workers/depth.ai'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import { modelProgress, parseDownloadProgress } from '../../model-progress'
import { SERVER_WRITE_RETRY, retryAsync } from '../../retry'

/** The feature's id, which its button reads the model progress under. */
export const PARALLAX_FEATURE_ID = 'parallax'

/**
 * Whether the map was saved as the item's `depth/{itemId}.png`:
 * `saved`; `view-only` (the server refused, 403: no write access, so the map
 * stays in this tab); `failed` (anything else, after retries).
 */
export type DepthSaveOutcome = 'saved' | 'view-only' | 'failed'

/** What `runParallax` calls out to. Tests replace it; production uses `defaultDeps`. */
export interface ParallaxDeps {
  estimate: (
    file: File,
    options?: { priority?: AiPriority; onProgress?: (progress: unknown) => void }
  ) => Promise<DepthResult>
  save: (itemId: string, png: Blob, signal: AbortSignal) => Promise<DepthSaveOutcome>
}

export const defaultDeps: ParallaxDeps = {
  // Loaded on first use, so the model client stays out of the page until a button is pressed.
  estimate: async (file, options) => (await import('@/workers/depth.ai')).estimateDepth(file, options),
  save: saveDepthMap,
}

/** A refusal from the server that retrying won't change. */
class RefusedError extends Error {}

/**
 * Saves a depth map as `depth/{itemId}.png`: a presigned PUT from
 * `/api/depth-map/:itemId`, then the PNG straight to S3. Plain `fetch`, so no
 * loader re-runs. Retried like any feature's server write; a 403 isn't.
 *
 * Never throws: the map works in this tab whether or not it was saved, and the
 * outcome goes to the button's hint.
 */
export async function saveDepthMap(
  itemId: string,
  png: Blob,
  signal: AbortSignal
): Promise<DepthSaveOutcome> {
  try {
    await retryAsync(
      async () => {
        const presign = await fetch(
          `/api/depth-map/${encodeURIComponent(itemId)}?intent=presign`,
          { signal }
        )
        if (presign.status === 403) throw new RefusedError('no write access')
        if (!presign.ok) throw new Error(`depth map presign answered ${presign.status}`)
        const { uploadUrl } = (await presign.json()) as { uploadUrl: string }
        // No `x-amz-acl`: Tigris would honour it and publish the map.
        const put = await fetch(uploadUrl, {
          method: 'PUT',
          body: png,
          headers: { 'Content-Type': 'image/png' },
          signal,
        })
        if (!put.ok) throw new Error(`depth map upload answered ${put.status}`)
      },
      { ...SERVER_WRITE_RETRY, signal, shouldRetry: (error) => !(error instanceof RefusedError) }
    )
    return 'saved'
  } catch (error) {
    if (error instanceof RefusedError) return 'view-only'
    console.warn('Depth map not saved', error)
    return 'failed'
  }
}

/** What a finished run hands to its button (`AiFeatureResult.data`). Stays in the browser. */
export type ParallaxData =
  | {
      flat: false
      /** The depth map as a PNG, nearest = white. */
      png: Blob
      width: number
      height: number
      /** Model run alone, in ms. */
      inferMs: number
      /** Whole job including worker start and model load, in ms. */
      totalMs: number
      /** Whether it was saved for the next visit. */
      saved: DepthSaveOutcome
    }
  | { flat: true }

/**
 * Estimates one image's depth and saves the map as the item's
 * `depth/{itemId}.png`, for the parallax effect on later visits. The map is
 * returned either way, so the effect shows in this tab even when saving fails.
 *
 * Outcomes: `estimated` (`data` is a `ParallaxData` with the PNG), `flat` (the
 * model found no depth to show; no map is returned), `skipped` (this browser
 * can't run the model; `data.reason` says why).
 *
 * @throws If the model or the image decode breaks.
 */
export async function runParallax(
  { itemId, file, trigger, signal }: AiFeatureRun,
  deps: ParallaxDeps = defaultDeps
): Promise<AiFeatureResult> {
  // A button press has someone watching a spinner: jump ahead of background work.
  // Model download progress goes to the button's hint line (`useModelProgress('parallax')`).
  const result = await deps
    .estimate(file, {
      priority: trigger === 'manual' ? 'interactive' : 'background',
      onProgress: (raw) => {
        const progress = parseDownloadProgress(raw)
        if (progress) modelProgress.publish(PARALLAX_FEATURE_ID, progress)
      },
    })
    .finally(() => modelProgress.clear(PARALLAX_FEATURE_ID))
  if (result.status === 'unavailable') return { outcome: 'skipped', data: { reason: result.reason } }
  if (result.flat) return { outcome: 'flat', data: { flat: true } satisfies ParallaxData }
  const saved = await deps.save(itemId, result.png, signal)
  return {
    outcome: 'estimated',
    data: {
      flat: false,
      png: result.png,
      width: result.width,
      height: result.height,
      inferMs: result.timing.inferMs,
      totalMs: result.totalMs,
      saved,
    } satisfies ParallaxData,
  }
}

/** The line beside the button after a run. Null when `data` isn't a `ParallaxData`. */
export function depthHint(data: unknown): string | null {
  const d = data as Partial<ParallaxData> | undefined
  if (!d || typeof d !== 'object') return null
  if (d.flat === true) return 'No depth found in this image.'
  if (d.flat === false && typeof d.width === 'number' && typeof d.totalMs === 'number') {
    const seconds = `${(d.totalMs / 1000).toFixed(1)} s`
    if (d.saved === 'saved') return `Depth map saved · ${seconds}`
    if (d.saved === 'view-only') return `Depth map ready · ${seconds} · view only`
    if (d.saved === 'failed') return `Depth map ready · ${seconds} · not saved`
    return `Depth map ready · ${seconds}`
  }
  return null
}
