/**
 * Earmark: sound search. CLAP listens to the sound of audio and video files in
 * the browser, ten seconds at a time, and stores one vector per moment
 * (`AudioMoment`), so a search for "dog barking" can find the second a dog
 * barks. The model runs in `app/workers/earmark.worker.ts` through the shared
 * AI queue.
 *
 * Button only for now: indexing after every upload waits for its switch in
 * AI & privacy.
 */
import { toCategory } from '@/utils/converters'
import { defineAiFeature } from '../../feature'
import { CLAP_AUDIO_MODEL } from './models'
import { EARMARK_FEATURE_ID, earmarkHint, runEarmark } from './run'

/** Files whose sound Earmark indexes: the item categories `save_audio_moments` accepts. */
export function hasEarmarkSound(file: File): boolean {
  const category = toCategory(file)
  return category === 'audio' || category === 'video'
}

export const earmarkFeature = defineAiFeature({
  id: EARMARK_FEATURE_ID,
  manual: {
    label: 'Index sounds',
    idleHint: 'Make its sounds searchable',
    doneHint: earmarkHint,
    input: 'none',
  },
  manualOnly: true,
  models: [CLAP_AUDIO_MODEL],
  appliesTo: ({ file }) => hasEarmarkSound(file),
  run: runEarmark,
})
