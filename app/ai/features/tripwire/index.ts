/**
 * Tripwire (docs/local-ai-features.md, feature 1): finds personal data and
 * secrets in a file's indexed text before it is shared. Exact detectors
 * (cards, Israeli IDs, IBANs, cloud keys) always run; GLiNER-PII adds names,
 * addresses and the rest, fp32 on WebGPU or quint8 on WASM
 * (docs/tripwire-spike.md). Results are stored per item and dropped when its
 * text changes (`sensitivity-actions.ts`).
 *
 * Switched by Settings → AI & privacy → "Scan before sharing" (`shareScan`),
 * off by default: turning it on downloads the model.
 *
 * It scans when a file is shared, never after an upload (owner, 13 Dec 2026):
 * it isn't in `DEFAULT_REGISTRY_FEATURES`. `appliesTo` still skips scanned
 * PDFs (OCR rewrites their text afterwards, which would drop the scan) and
 * media files, for a browser whose `stashly:ai-registry` switch adds it. The
 * backfill scans those PDFs once OCR has read them; media files are scanned
 * when shared.
 */
import { defineAiFeature } from '../../feature'
import { TRIPWIRE_MODEL, TRIPWIRE_MODELS } from './models'
import { runTripwire } from './run'

export { TRIPWIRE_MODELS }

const GPU_MODELS = TRIPWIRE_MODELS.filter((model) => model.backend === 'webgpu')

const MEDIA_TYPE = /^(image|video|audio)\//

export const tripwireFeature = defineAiFeature({
  id: 'tripwire',
  gate: 'shareScan',
  models: [TRIPWIRE_MODEL],
  appliesTo: ({ file, needsOcr }) => !needsOcr && !MEDIA_TYPE.test(file.type),
  backfill: {
    id: 'tripwire',
    input: 'none',
    models: [TRIPWIRE_MODEL],
    // False once the WebGPU model failed in this tab.
    ready: async () =>
      (await (await import('@/workers/tripwire.ai')).chooseTripwireModel(GPU_MODELS)) !== null,
  },
  run: ({ itemId, signal, trigger }) =>
    runTripwire({
      itemId,
      signal,
      // The WASM model may not be stored, and a backfill never downloads.
      models: trigger === 'backfill' ? GPU_MODELS : TRIPWIRE_MODELS,
      priority: 'background',
    }),
  share: {
    // Planned, not called yet: the share dialog runs `useTripwireScan`, which
    // calls `runTripwire` itself (stored scan first, progress, exact detectors
    // only when the switch is off). See `share` in `feature.ts`.
    // Someone is waiting on the share dialog: jump ahead of background work.
    run: ({ itemId, signal }) =>
      runTripwire({
        itemId,
        signal,
        models: TRIPWIRE_MODELS,
        priority: 'interactive',
      }),
  },
})
