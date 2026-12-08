/**
 * Echo's run: reads the item's indexed text aloud with BlueV3, saves the
 * narration beside the file, and hands it to the item page's player.
 */
import { fetchScanText } from '@/ai/features/tripwire/api'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import { modelProgress, runHints } from '../../model-progress'
import { modelUse, recordResult, type AiModelUse } from '../../results'
import { narrationAudioKey, narrationMetaKey } from '@/utils/narration'
import { textFromChunks } from '@/utils/echo-text'
import { ECHO_BLUE, ECHO_RENIKUD } from './models'
import { echoStore } from './store'

export const ECHO_FEATURE_ID = 'echo'

/** What a finished run hands its button. */
export type EchoData =
  | { kind: 'read'; saved: 'saved' | 'view-only' | 'failed'; sentences: number }
  | { kind: 'no-text' }
  | { kind: 'language' }

/** The line under the Listen button after a run. */
export function echoHint(data: unknown): string | null {
  const d = data as EchoData | undefined
  if (!d) return null
  if (d.kind === 'no-text') return 'No text to read yet. It appears once the file is indexed.'
  if (d.kind === 'language') return 'Echo reads Hebrew and English only.'
  if (d.saved === 'saved') return 'Narration saved'
  if (d.saved === 'view-only') return 'Plays in this tab only (view access)'
  return 'Narration not saved'
}

/** The files behind a narration: BlueV3, and RenikudPlus for Hebrew. */
export function echoModels(lang: 'he' | 'en'): AiModelUse[] {
  return modelUse([...Object.values(ECHO_BLUE), ...(lang === 'he' ? [ECHO_RENIKUD] : [])])
}

export async function runEcho(run: AiFeatureRun): Promise<AiFeatureResult> {
  const { itemId, signal } = run
  const { readAloud } = await import('@/workers/echo.ai')
  const { encodeNarration, narrationMeta, saveNarration } = await import('./save')
  runHints.publish(ECHO_FEATURE_ID, 'Reading the text…')
  try {
    const text = textFromChunks((await fetchScanText(itemId, signal)).chunks)
    if (!text.trim()) return { outcome: 'no-text', data: { kind: 'no-text' } satisfies EchoData }
    const narration = await readAloud(text, {
      voice: echoStore.voice(),
      signal,
      onProgress: (done, total) => runHints.publish(ECHO_FEATURE_ID, `Reading sentence ${Math.min(done + 1, total)} of ${total}`),
      onDownload: (progress) => modelProgress.publish(ECHO_FEATURE_ID, progress),
    })
    modelProgress.clear(ECHO_FEATURE_ID)
    if (!narration) return { outcome: 'language', data: { kind: 'language' } satisfies EchoData }
    runHints.publish(ECHO_FEATURE_ID, 'Saving…')
    const audio = await encodeNarration(narration)
    const saved = await saveNarration(itemId, narration, signal, audio)
    echoStore.publish({ itemId, source: 'made', audioUrl: URL.createObjectURL(audio), meta: narrationMeta(narration), saved })
    if (saved === 'saved') {
      const s3Keys = [narrationAudioKey(itemId), narrationMetaKey(itemId)]
      await recordResult({ itemId, featureId: 'echo', models: echoModels(narration.lang), s3Keys }, signal)
    }
    return { outcome: 'read', data: { kind: 'read', saved, sentences: narration.segments.length } satisfies EchoData }
  } finally {
    modelProgress.clear(ECHO_FEATURE_ID)
    runHints.clear(ECHO_FEATURE_ID)
  }
}
