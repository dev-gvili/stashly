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
 * Upload runs skip scanned PDFs (OCR rewrites their text afterwards, which
 * would drop the scan) and media files (images are captioned, not read for
 * text here); those are scanned when shared.
 */
import { defineAiFeature } from '../../feature'
import { TRIPWIRE_MODEL, TRIPWIRE_MODELS } from './models'
import { runTripwire } from './run'

export { TRIPWIRE_MODELS }

const MEDIA_TYPE = /^(image|video|audio)\//

export const tripwireFeature = defineAiFeature({
  id: 'tripwire',
  gate: 'shareScan',
  models: [TRIPWIRE_MODEL],
  appliesTo: ({ file, needsOcr }) => !needsOcr && !MEDIA_TYPE.test(file.type),
  run: ({ itemId, signal }) =>
    runTripwire({
      itemId,
      signal,
      models: TRIPWIRE_MODELS,
      priority: 'background',
    }),
  share: {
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
