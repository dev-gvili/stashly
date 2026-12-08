/**
 * GLiNER-PII Edge (Apache-2.0), pinned 2 Dec 2026: fp32 on WebGPU or quint8 on
 * WASM, with the tokenizer both share.
 */
import { assertModel, type AiModel, type AiModelSpec } from '@/ai/models'

const GLINER = {
  repo: 'knowledgator/gliner-pii-edge-v1.0',
  revision: '9b7f39b0a2da971a5beea78d35f1539d4009c891',
} as const

/** Best first: fp32 is fastest and most accurate on WebGPU; quint8 gains nothing there but runs well on WASM. */
export const TRIPWIRE_MODELS: readonly AiModelSpec[] = [
  {
    ...GLINER,
    file: 'onnx/model.onnx',
    bytes: 181_078_966,
    sha256: '4ca588722e6d79447ad4c9c230eeba3d9d472c672a9598184a34e9f77fc35836',
    backend: 'webgpu',
    dtype: 'fp32',
  },
  {
    ...GLINER,
    file: 'onnx/model_quint8.onnx',
    bytes: 45_820_894,
    sha256: '988acb03456b26e2d9f2521016d820310c2ed64deb4a846297d3289f0c2eb7e4',
    backend: 'wasm',
    dtype: 'q8',
  },
]

export const TRIPWIRE_TOKENIZER = {
  tokenizer: {
    ...GLINER,
    file: 'tokenizer.json',
    bytes: 3_583_593,
    sha256: '84b3a9b18f04a0ccd03b72d9f871b7e0bec40fd7021ef50bc30a7c3693c11205',
    backend: 'wasm',
    dtype: null,
  },
  config: {
    ...GLINER,
    file: 'tokenizer_config.json',
    bytes: 21_214,
    sha256: '3398f6d1ad4b4c4f9874d390d060a75c58cad5e5ce9b22841b3e40643b4ada27',
    backend: 'wasm',
    dtype: null,
  },
} satisfies Record<string, AiModelSpec>

export const TRIPWIRE_MODEL: AiModel = {
  id: 'gliner-pii-edge',
  name: 'GLiNER PII Edge',
  use: 'Scan before sharing',
  /** Measured 8 Dec 2026, GTX 1650: full 1,500-character chunks. */
  vramMB: 610,
  variants: TRIPWIRE_MODELS.map((weights) => [weights, ...Object.values(TRIPWIRE_TOKENIZER)]),
}

assertModel(TRIPWIRE_MODEL)
