/**
 * Image captions: Florence-2 describes an uploaded image in the browser and the
 * caption becomes the item's description, unless it already has one. The model
 * runs in `app/workers/caption.worker.ts` through the shared WebGPU queue.
 */
import { isCaptionableImage } from '@/utils/caption-text'
import { EMBEDDING_MODEL } from '../../embedding-model'
import { defineAiFeature } from '../../feature'
import { CAPTION_MODEL } from './models'
import { runCaption } from './run'

export const captionFeature = defineAiFeature({
  id: 'caption',
  gate: 'caption',
  manual: { label: 'Caption', onlyWithoutDescription: true },
  models: [CAPTION_MODEL],
  backfill: { id: 'caption', input: 'file', models: [CAPTION_MODEL, EMBEDDING_MODEL] },
  appliesTo: ({ file }) => isCaptionableImage(file.type),
  run: (run) => runCaption(run),
})
