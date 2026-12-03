import type { AiPriority } from '@/workers/ai-queue'
import type { DepthResult } from '@/workers/depth.ai'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import { modelProgress, parseDownloadProgress } from '../../model-progress'

/** The feature's id, which its button reads the model progress under. */
export const PARALLAX_FEATURE_ID = 'parallax'

/** What `runParallax` calls out to. Tests replace it; production uses `defaultDeps`. */
export interface ParallaxDeps {
  estimate: (
    file: File,
    options?: { priority?: AiPriority; onProgress?: (progress: unknown) => void }
  ) => Promise<DepthResult>
}

export const defaultDeps: ParallaxDeps = {
  // Loaded on first use, so the model client stays out of the page until a button is pressed.
  estimate: async (file, options) => (await import('@/workers/depth.ai')).estimateDepth(file, options),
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
    }
  | { flat: true }

/**
 * Estimates one image's depth. Nothing is saved yet: the map lives in the
 * browser for the button to show.
 *
 * Outcomes: `estimated` (`data` is a `ParallaxData` with the PNG), `flat` (the
 * model found no depth to show; no map is returned), `skipped` (this browser
 * can't run the model; `data.reason` says why).
 *
 * @throws If the model or the image decode breaks.
 */
export async function runParallax(
  { file, trigger }: AiFeatureRun,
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
  return {
    outcome: 'estimated',
    data: {
      flat: false,
      png: result.png,
      width: result.width,
      height: result.height,
      inferMs: result.timing.inferMs,
      totalMs: result.totalMs,
    } satisfies ParallaxData,
  }
}

/** The line beside the button after a run. Null when `data` isn't a `ParallaxData`. */
export function depthHint(data: unknown): string | null {
  const d = data as Partial<ParallaxData> | undefined
  if (!d || typeof d !== 'object') return null
  if (d.flat === true) return 'No depth found in this image.'
  if (d.flat === false && typeof d.width === 'number' && typeof d.totalMs === 'number') {
    return `Depth map ready · ${(d.totalMs / 1000).toFixed(1)} s`
  }
  return null
}
