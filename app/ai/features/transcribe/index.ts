/**
 * Transcribe: writes down the speech in audio and video files with TinyASR, on
 * this device's processor (`docs/speech-plan.md`).
 *
 * Off: the button shows only in a browser with the developer switch
 * `stashly:speech` on (`isSpeechOn`). It never runs after an upload or from the
 * idle backfill, and its models aren't listed in Settings, until the owner has
 * approved where the text is saved and how it looks. The two Transcribe
 * switches in Settings still do nothing.
 */
import { toCategory } from '@/utils/converters'
import { isSpeechOn } from '@/utils/speech'
import { defineAiFeature } from '../../feature'
import { SPEECH_MODELS } from './models'
import { runTranscribe, TRANSCRIBE_FEATURE_ID, transcribeHint } from './run'

export const transcribeFeature = defineAiFeature({
  id: TRANSCRIBE_FEATURE_ID,
  manual: {
    label: 'Transcribe',
    idleHint: 'Write down what is said',
    doneHint: transcribeHint,
    input: 'none',
  },
  manualOnly: true,
  preview: true,
  models: SPEECH_MODELS,
  appliesTo: ({ file }) => {
    const category = toCategory(file)
    return (category === 'audio' || category === 'video') && isSpeechOn()
  },
  run: runTranscribe,
})
