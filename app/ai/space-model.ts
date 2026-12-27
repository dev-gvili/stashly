/**
 * One Space's text model, pinned: EmbeddingGemma 2 (Apache-2.0), its text half
 * only. It reads Hebrew and English (docs/one-space-plan.md). Not a registry
 * feature, for the same reason as `embedding-model.ts`: the backfill and the
 * search box call it directly.
 */
import { spaceBatchFor } from '@/utils/space'
import { assertModel, type AiModel } from './models'

export const SPACE_TEXT = {
  repo: 'onnx-community/embeddinggemma-2-ONNX',
  revision: 'daa72c51243991dfcaf9f9137d2c573d8f7790c0',
} as const

const file = { ...SPACE_TEXT, backend: 'webgpu', dtype: null } as const

export const SPACE_TEXT_MODEL: AiModel = {
  id: 'embeddinggemma-2-text',
  name: 'EmbeddingGemma 2',
  use: 'Search by meaning, Hebrew and English',
  /** With the passages a 4 GB card reads at once. Counted, not measured on a card (`space.ts`). */
  vramMB: spaceBatchFor(3_000).vramMB,
  variants: [
    [
      { ...file, file: 'onnx/model_q4.onnx', bytes: 490_742, sha256: 'f9eeba97acddf139b8ee2ddf04bc30dceafa88de93fadf74d7644e0d61a477a9', dtype: 'q4' },
      { ...file, file: 'onnx/model_q4.onnx_data', bytes: 174_028_800, sha256: 'c3975f2d1ab7a1878ae31a7d7a9b7804a827aff3800b60dfceafce21cac3df49', dtype: 'q4' },
      { ...file, file: 'config.json', bytes: 5_031, sha256: '8d011bfe08b5e345bbe0b81e5c6fd02c381920b345b986047bc2a33ce7b90d1d' },
      { ...file, file: 'tokenizer.json', bytes: 32_170_510, sha256: '4d777ef5bdc1aa36227abdfb77c3e49e7b9c892d16e1b6bda41c393504828be4' },
      { ...file, file: 'tokenizer_config.json', bytes: 1_599, sha256: '17bd5d6e9364ca49a534e1502076593317c298d4a663623091ed45388f004874' },
    ],
  ],
}

assertModel(SPACE_TEXT_MODEL)
