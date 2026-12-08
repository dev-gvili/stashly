/**
 * Parallax: Depth Anything V3 Mono Large estimates a photo's depth in the browser
 * (`app/workers/depth.worker.ts`, through the shared WebGPU queue). Manual
 * button only: it is never queued after an upload until its cost on real
 * libraries is measured.
 */
import { isCaptionableImage } from '@/utils/caption-text'
import { PARALLAX_MODEL } from '@/utils/depth-map'
import { defineAiFeature } from '../../feature'
import { PARALLAX_FEATURE_ID, depthHint, runParallax } from './run'

export const parallaxFeature = defineAiFeature({
  id: PARALLAX_FEATURE_ID,
  manual: { label: 'Depth map', idleHint: 'No depth map yet', doneHint: depthHint },
  manualOnly: true,
  models: [PARALLAX_MODEL],
  appliesTo: ({ file }) => isCaptionableImage(file.type),
  run: (run) => runParallax(run),
})
