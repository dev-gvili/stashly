/**
 * The text-embedding model behind search, pinned: a different file would make
 * vectors that don't compare with the ones already stored. Not a registry
 * feature (the indexing queue and the search box call it directly), so it is
 * declared here.
 */
import { assertModel, type AiModel } from './models'

export const EMBEDDING = {
  repo: 'Xenova/all-mpnet-base-v2',
  revision: 'e086c5e0b3a57b0ce46dd6d9c0662948860b35f3',
} as const

const text = { ...EMBEDDING, backend: 'webgpu', dtype: null } as const

export const EMBEDDING_MODEL: AiModel = {
  id: 'all-mpnet-base-v2',
  name: 'MPNet base v2',
  variants: [
    [
      { ...EMBEDDING, file: 'onnx/model_q4.onnx', bytes: 149_216_276, dtype: 'q4', backend: 'webgpu' },
      { ...text, file: 'config.json', bytes: 591 },
      { ...text, file: 'tokenizer.json', bytes: 710_944 },
      { ...text, file: 'tokenizer_config.json', bytes: 357 },
    ],
  ],
}

assertModel(EMBEDDING_MODEL)
