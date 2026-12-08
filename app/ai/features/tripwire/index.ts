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
import type { AiModel, AiModelSpec } from '../../models'
import { defineAiFeature } from '../../feature'
import { runTripwire } from './run'

const REPO = 'knowledgator/gliner-pii-edge-v1.0'
/** Pinned 2 Dec 2026 (Apache-2.0). Bump with the Cache Storage name in the worker. */
const REVISION = '9b7f39b0a2da971a5beea78d35f1539d4009c891'

/** Best first: fp32 is fastest and most accurate on WebGPU; quint8 gains nothing there but runs well on WASM. */
export const TRIPWIRE_MODELS: readonly AiModelSpec[] = [
  {
    repo: REPO,
    revision: REVISION,
    file: 'onnx/model.onnx',
    bytes: 181_078_966,
    backend: 'webgpu',
    dtype: 'fp32',
  },
  {
    repo: REPO,
    revision: REVISION,
    file: 'onnx/model_quint8.onnx',
    bytes: 45_820_894,
    backend: 'wasm',
    dtype: 'q8',
  },
]

const TRIPWIRE_MODEL: AiModel = {
  id: 'gliner-pii-edge',
  name: 'GLiNER PII Edge',
  variants: TRIPWIRE_MODELS.map((file) => [file]),
}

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
