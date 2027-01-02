/**
 * Transcribe's run: writes down the speech of one audio or video file and saves
 * it as search passages, a bite at a time. A run that was cut short goes on
 * where the saved text ends.
 */
import { formatClock } from '@/utils/formaters'
import { toPassages } from '@/utils/speech'
import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import {
  modelProgress,
  parseDownloadProgress,
  runHints,
} from '../../model-progress'
import { modelUse } from '../../results'
import { UnsupportedAudioError } from '../earmark/audio-stream'
import { storedFileUrl } from '../earmark/api'
import { saveSpeech, SpeechRequestError, speechProgress } from './api'
import {
  LANGUAGE_DETECTOR,
  SPEECH_DETECTOR,
  SPEECH_PACKS,
  speechFiles,
} from './models'

export const TRANSCRIBE_FEATURE_ID = 'transcribe'

/** What a finished run hands its button. */
export type TranscribeData =
  | { kind: 'transcribed'; words: number; seconds: number }
  | { kind: 'no-speech' }
  | { kind: 'other-language'; language: string }
  /** This browser can't decode the file's sound. */
  | { kind: 'unsupported' }
  /** Another tab or device is writing this recording. */
  | { kind: 'elsewhere' }

/** The line beside the Transcribe button after a run. */
export function transcribeHint(data: unknown): string | null {
  const d = data as TranscribeData | undefined
  if (!d) return null
  if (d.kind === 'no-speech') return 'No speech in this file'
  if (d.kind === 'other-language')
    return "This file's language can't be written yet"
  if (d.kind === 'unsupported')
    return "This browser can't read this file's sound"
  if (d.kind === 'elsewhere') return 'This file is being written in another tab'
  return `${d.words.toLocaleString('en-US')} words through ${formatClock(d.seconds)}, saved`
}

/** Where a run goes on, from the text and the model file saved before. */
function resumeFrom(savedTo: number | null, files: readonly string[]) {
  const pack = SPEECH_PACKS.find(({ weights }) => files.includes(weights.file))
  return savedTo === null || !pack
    ? undefined
    : { from: savedTo, languages: pack.languages }
}

/**
 * Outcomes: `transcribed`, `no-speech`, `other-language`, `unsupported`,
 * `elsewhere`. A recording that is written already isn't listened to again. A
 * file in memory is read from memory; a button press hands an empty `File`, and
 * then the stored object is read with ranged requests.
 *
 * @throws If the model breaks, or a save fails after its retries. What was
 *   saved before stays, and the next run goes on from there.
 */
export async function runTranscribe({
  itemId,
  file,
  signal,
  emitChunks,
}: AiFeatureRun): Promise<AiFeatureResult> {
  const stored = async () =>
    ({ kind: 'url', url: await storedFileUrl(itemId, signal) }) as const
  const finished = (data: TranscribeData): AiFeatureResult => ({
    outcome: data.kind,
    data,
  })
  runHints.publish(TRANSCRIBE_FEATURE_ID, 'Listening…')
  try {
    const before = await speechProgress(itemId, signal)
    let { savedTo, words } = before
    if (before.complete)
      return finished(
        savedTo === null
          ? { kind: 'no-speech' }
          : { kind: 'transcribed', words, seconds: savedTo }
      )

    const resume = resumeFrom(savedTo, before.files)
    let models = modelUse(
      resume
        ? speechFiles(resume.languages[0]!)
        : [SPEECH_DETECTOR, LANGUAGE_DETECTOR]
    )
    const save = async (
      passages: ReturnType<typeof toPassages>,
      done: boolean
    ) => {
      const chunks = await saveSpeech(
        { itemId, after: savedTo, passages, done, models },
        signal
      )
      savedTo = passages.at(-1)?.tEnd ?? savedTo
      if (chunks.length) emitChunks(chunks)
    }
    const { transcribeSpeech } = await import('@/workers/speech.ai')
    const isStored = file.size === 0
    const result = await transcribeSpeech(
      isStored ? await stored() : { kind: 'blob', blob: file },
      {
        signal,
        resume,
        refreshSource: isStored ? stored : undefined,
        onProgress: (raw) => {
          const progress = parseDownloadProgress(raw)
          if (progress) modelProgress.publish(TRANSCRIBE_FEATURE_ID, progress)
        },
        onWords: async (bite, { heardTo, language }) => {
          modelProgress.clear(TRANSCRIBE_FEATURE_ID)
          models = modelUse(speechFiles(language))
          await save(toPassages(bite, savedTo ?? 0), false)
          words += bite.filter(({ join }) => !join).length
          runHints.publish(
            TRANSCRIBE_FEATURE_ID,
            `Writing… ${formatClock(heardTo)} done`
          )
        },
      }
    )
    if (result.status === 'other-language')
      return finished({ kind: 'other-language', language: result.language })
    await save([], true)
    return finished(
      savedTo === null
        ? { kind: 'no-speech' }
        : { kind: 'transcribed', words, seconds: savedTo }
    )
  } catch (error) {
    if (error instanceof UnsupportedAudioError)
      return finished({ kind: 'unsupported' })
    if (error instanceof SpeechRequestError && error.status === 409)
      return finished({ kind: 'elsewhere' })
    throw error
  } finally {
    modelProgress.clear(TRANSCRIBE_FEATURE_ID)
    runHints.clear(TRANSCRIBE_FEATURE_ID)
  }
}
