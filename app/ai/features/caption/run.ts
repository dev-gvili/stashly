import type { AiPriority } from '@/workers/ai-queue'
import type { CaptionResult } from '@/workers/caption.ai'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import { retryAsync, SERVER_WRITE_RETRY, type RetryOptions } from '../../retry'
import { saveCaption, type SaveCaptionInput, type SaveCaptionResult } from './api'

/** What `runCaption` calls out to. Tests replace it; production uses `defaultDeps`. */
export interface CaptionDeps {
  caption: (file: File, options?: { priority?: AiPriority }) => Promise<CaptionResult>
  save: (input: SaveCaptionInput, signal: AbortSignal) => Promise<SaveCaptionResult>
  retry: Pick<RetryOptions, 'retries' | 'delayMs'>
}

export const defaultDeps: CaptionDeps = {
  // Loaded on first use, so the model client stays out of the page until an image needs it.
  caption: async (file, options) =>
    (await import('@/workers/caption.ai')).captionImage(file, options),
  save: saveCaption,
  retry: SERVER_WRITE_RETRY,
}

/**
 * Captions one image and saves the caption as its description.
 *
 * Outcomes: `captioned` (saved and handed out for embedding; `data` carries the
 * description for a button to show), `kept` (the item already had a
 * description, never overwritten; `data` carries that description when the
 * server returned it, so a page with stale data can show it), `skipped` (this browser can't caption, or
 * the model said too little to keep). Only the save retries.
 *
 * @throws If the model, the image decode or the save (after retries) breaks.
 */
export async function runCaption(
  { itemId, file, signal, emitChunks, trigger }: AiFeatureRun,
  deps: CaptionDeps = defaultDeps
): Promise<AiFeatureResult> {
  // A button press has someone watching a spinner: jump ahead of background work.
  const result = await deps.caption(file, {
    priority: trigger === 'manual' ? 'interactive' : 'background',
  })
  if (result.status !== 'captioned' || result.caption === null) return { outcome: 'skipped' }

  const caption = result.caption
  const saved = await retryAsync(
    () => deps.save({ itemId, caption, durationMs: result.totalMs }, signal),
    { ...deps.retry, signal }
  )
  if (!saved.saved) {
    return saved.description
      ? { outcome: 'kept', data: { description: saved.description } }
      : { outcome: 'kept' }
  }

  emitChunks(saved.chunks)
  return { outcome: 'captioned', data: { description: caption } }
}
