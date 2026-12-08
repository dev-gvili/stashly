import type { AiPriority } from '@/workers/ai-queue'
import type { DepthResult } from '@/workers/depth.ai'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import { modelProgress, parseDownloadProgress } from '../../model-progress'
import { modelUse, recordResult } from '../../results'
import { SERVER_WRITE_RETRY, retryAsync } from '../../retry'
import { fitLongEdge } from '@/utils/caption-text'
import { DEPTH_COLOR_LONG_EDGE, PARALLAX_MODEL, depthColorKey, depthMapKey } from '@/utils/depth-map'

/** The feature's id, which its button reads the model progress under. */
export const PARALLAX_FEATURE_ID = 'parallax'

/**
 * Whether the map was saved as the item's `depth/{itemId}.png` (with its
 * colour copy `depth/{itemId}.webp`, when one could be made):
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
  /** A small colour copy of the whole photo, saved with the map for the gallery's sway. */
  colorCopy: (file: File) => Promise<Blob>
  save: (
    itemId: string,
    files: { png: Blob; color: Blob | null },
    signal: AbortSignal
  ) => Promise<DepthSaveOutcome>
  /** Records the saved map, with the objects it is in. */
  record: (itemId: string, s3Keys: string[], signal: AbortSignal) => Promise<void>
}

export const defaultDeps: ParallaxDeps = {
  // Loaded on first use, so the model client stays out of the page until a button is pressed.
  estimate: async (file, options) => (await import('@/workers/depth.ai')).estimateDepth(file, options),
  colorCopy: makeColorCopy,
  save: saveDepthMap,
  record: (itemId, s3Keys, signal) =>
    recordResult({ itemId, featureId: 'parallax', models: modelUse(PARALLAX_MODEL.variants[0]!), s3Keys }, signal),
}

/**
 * The photo scaled to `DEPTH_COLOR_LONG_EDGE` px on its long side (never up),
 * as WebP. It covers the same frame as the depth map, which the gallery's
 * square or cropped thumbnails don't.
 */
export async function makeColorCopy(file: File): Promise<Blob> {
  const full = await createImageBitmap(file)
  const size = fitLongEdge(full.width, full.height, DEPTH_COLOR_LONG_EDGE)
  full.close()
  const bitmap = await createImageBitmap(file, {
    resizeWidth: size.width,
    resizeHeight: size.height,
    resizeQuality: 'high',
  })
  const canvas = new OffscreenCanvas(size.width, size.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no 2d context')
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })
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
  { png, color }: { png: Blob; color: Blob | null },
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
        const { uploadUrl, colorUploadUrl } = (await presign.json()) as {
          uploadUrl: string
          colorUploadUrl: string
        }
        // No `x-amz-acl`: Tigris would honour it and publish the map. The
        // colour copy goes first, so a newly saved map always has its copy
        // beside it when the gallery lists them.
        const put = (url: string, body: Blob, type: string) =>
          fetch(url, { method: 'PUT', body, headers: { 'Content-Type': type }, signal })
        if (color) {
          const colorPut = await put(colorUploadUrl, color, 'image/webp')
          if (!colorPut.ok) throw new Error(`depth colour copy upload answered ${colorPut.status}`)
        }
        const mapPut = await put(uploadUrl, png, 'image/png')
        if (!mapPut.ok) throw new Error(`depth map upload answered ${mapPut.status}`)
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
  // Without a colour copy the map still works on the item page; the gallery
  // just won't sway this image.
  const color = await deps.colorCopy(file).catch((error) => {
    console.warn('Depth colour copy not made', error)
    return null
  })
  const saved = await deps.save(itemId, { png: result.png, color }, signal)
  if (saved === 'saved') {
    await deps.record(itemId, color ? [depthMapKey(itemId), depthColorKey(itemId)] : [depthMapKey(itemId)], signal)
  }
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
