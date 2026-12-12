/**
 * Earmark's run: embeds the sound of one audio or video file with CLAP and
 * saves the moments, a batch at a time, so sound search can find it.
 */
import { UnsupportedAudioError } from './audio-stream'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import {
  modelProgress,
  parseDownloadProgress,
  runHints,
} from '../../model-progress'
import { modelUse, recordResult } from '../../results'
import { formatClock } from '@/utils/formaters'
import { saveMoments, storedFileUrl } from './api'

export const EARMARK_FEATURE_ID = 'earmark'

/** What a finished run hands its button. */
export type EarmarkData =
  | { kind: 'indexed'; moments: number; seconds: number }
  /** Every window was below the silence level: nothing to search. */
  | { kind: 'silent' }
  /** This browser can't decode the file's sound. */
  | { kind: 'unsupported' }

/** The line under the Index sounds button after a run. */
export function earmarkHint(data: unknown): string | null {
  const d = data as EarmarkData | undefined
  if (!d) return null
  if (d.kind === 'silent') return 'No sound to index: the file is silent'
  if (d.kind === 'unsupported')
    return "This browser can't read this file's sound"
  return `Sounds indexed through ${formatClock(d.seconds)}`
}

/**
 * Indexes the file's sound. A file in memory (an upload) is read from memory;
 * a button press, which hands an empty `File`, reads the stored object with
 * ranged requests instead of downloading it whole.
 *
 * Outcomes: `indexed`, `silent`, `unsupported` (the browser can't decode the
 * codec), `skipped` (this browser can't run the model).
 *
 * @throws If the model breaks, or a save fails after its retries.
 */
export async function runEarmark({
  itemId,
  file,
  signal,
  trigger,
}: AiFeatureRun): Promise<AiFeatureResult> {
  const { indexSounds } = await import('@/workers/earmark.ai')
  runHints.publish(EARMARK_FEATURE_ID, 'Listening…')
  try {
    const stored = file.size === 0
    const source = stored
      ? ({ kind: 'url', url: await storedFileUrl(itemId, signal) } as const)
      : ({ kind: 'blob', blob: file } as const)
    let lastEnd = 0
    const result = await indexSounds(source, {
      signal,
      // A long file outlives one signed URL.
      refreshSource: stored
        ? async () =>
            ({ kind: 'url', url: await storedFileUrl(itemId, signal) }) as const
        : undefined,
      // A button press has someone watching a spinner: jump ahead of background work.
      priority: trigger === 'manual' ? 'interactive' : 'background',
      onProgress: (raw) => {
        const progress = parseDownloadProgress(raw)
        if (progress) modelProgress.publish(EARMARK_FEATURE_ID, progress)
      },
      onBatch: async (moments, { first }) => {
        modelProgress.clear(EARMARK_FEATURE_ID)
        // The first batch drops the moments of an earlier run.
        await saveMoments({ itemId, moments, replace: first }, signal)
        lastEnd = moments.at(-1)!.tEnd
        runHints.publish(
          EARMARK_FEATURE_ID,
          `Listening… ${formatClock(lastEnd)} indexed`
        )
      },
    })
    if (result.status === 'unavailable') return { outcome: 'skipped' }
    // A silent file is done too: recorded, so the backfill doesn't read it again.
    await recordResult(
      { itemId, featureId: EARMARK_FEATURE_ID, models: modelUse(result.files) },
      signal
    )
    if (result.moments === 0)
      return {
        outcome: 'silent',
        data: { kind: 'silent' } satisfies EarmarkData,
      }
    return {
      outcome: 'indexed',
      data: {
        kind: 'indexed',
        moments: result.moments,
        seconds: lastEnd,
      } satisfies EarmarkData,
    }
  } catch (err) {
    if (err instanceof UnsupportedAudioError) {
      return {
        outcome: 'unsupported',
        data: { kind: 'unsupported' } satisfies EarmarkData,
      }
    }
    throw err
  } finally {
    modelProgress.clear(EARMARK_FEATURE_ID)
    runHints.clear(EARMARK_FEATURE_ID)
  }
}
