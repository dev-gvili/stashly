/**
 * Transcribe's run: writes down the speech of one audio or video file.
 *
 * Nothing is saved yet: the place for the text is a database change that waits
 * for the owner's approval (`docs/speech-plan.md`, "Where the text is saved").
 * Until then the words go to whoever pressed the button, and no
 * `DerivedArtifact` row says the file was done.
 */
import { formatClock } from '@/utils/formaters'
import type { SpeechWord } from '@/utils/speech'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import {
  modelProgress,
  parseDownloadProgress,
  runHints,
} from '../../model-progress'
import { UnsupportedAudioError } from '../earmark/audio-stream'
import { storedFileUrl } from '../earmark/api'

export const TRANSCRIBE_FEATURE_ID = 'transcribe'

/** What a finished run hands its button. */
export type TranscribeData =
  | {
      kind: 'transcribed'
      words: SpeechWord[]
      language: string
      seconds: number
    }
  | { kind: 'no-speech' }
  | { kind: 'other-language'; language: string }
  /** This browser can't decode the file's sound. */
  | { kind: 'unsupported' }

/** The line beside the Transcribe button after a run. */
export function transcribeHint(data: unknown): string | null {
  const d = data as TranscribeData | undefined
  if (!d) return null
  if (d.kind === 'no-speech') return 'No speech in this file'
  if (d.kind === 'other-language')
    return "This file's language can't be written yet"
  if (d.kind === 'unsupported')
    return "This browser can't read this file's sound"
  return `${d.words.length.toLocaleString('en-US')} words through ${formatClock(d.seconds)}, not saved yet`
}

/**
 * Outcomes: `transcribed`, `no-speech`, `other-language`, `unsupported`. A file
 * in memory is read from memory; a button press hands an empty `File`, and then
 * the stored object is read with ranged requests.
 *
 * @throws If the model breaks.
 */
export async function runTranscribe({
  itemId,
  file,
  signal,
}: AiFeatureRun): Promise<AiFeatureResult> {
  const { transcribeSpeech } = await import('@/workers/speech.ai')
  const stored = async () =>
    ({ kind: 'url', url: await storedFileUrl(itemId, signal) }) as const
  const words: SpeechWord[] = []
  const finished = (data: TranscribeData): AiFeatureResult => ({
    outcome: data.kind,
    data,
  })
  runHints.publish(TRANSCRIBE_FEATURE_ID, 'Listening…')
  try {
    const isStored = file.size === 0
    const result = await transcribeSpeech(
      isStored ? await stored() : { kind: 'blob', blob: file },
      {
        signal,
        refreshSource: isStored ? stored : undefined,
        onProgress: (raw) => {
          const progress = parseDownloadProgress(raw)
          if (progress) modelProgress.publish(TRANSCRIBE_FEATURE_ID, progress)
        },
        onWords: (bite, { heardTo }) => {
          modelProgress.clear(TRANSCRIBE_FEATURE_ID)
          for (const word of bite) words.push(word)
          runHints.publish(
            TRANSCRIBE_FEATURE_ID,
            `Writing… ${formatClock(heardTo)} done`
          )
        },
      }
    )
    if (result.status === 'no-speech') return finished({ kind: 'no-speech' })
    if (result.status === 'other-language')
      return finished({ kind: 'other-language', language: result.language })
    return finished({
      kind: 'transcribed',
      words,
      language: result.language,
      seconds: result.seconds,
    })
  } catch (error) {
    if (error instanceof UnsupportedAudioError)
      return finished({ kind: 'unsupported' })
    throw error
  } finally {
    modelProgress.clear(TRANSCRIBE_FEATURE_ID)
    runHints.clear(TRANSCRIBE_FEATURE_ID)
  }
}
