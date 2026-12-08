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
  use: 'Search by meaning',
  /** Measured 8 Dec 2026, GTX 1650: full batches of 16; about 940 at rest. */
  vramMB: 1_330,
  variants: [
    [
      { ...EMBEDDING, file: 'onnx/model_q4.onnx', bytes: 149_216_276, sha256: 'eed15117b44ed111659c234f2b2f8215b1064fb3f660420335bd59564041c161', dtype: 'q4', backend: 'webgpu' },
      { ...text, file: 'config.json', bytes: 591, sha256: 'a783505a4e839b61700aa61d249d381d00addfb9cf3221359e2d30a6da6c6499' },
      { ...text, file: 'tokenizer.json', bytes: 710_944, sha256: 'd00dad6f80b7eab804479a58634a58a50966366627f847e47848bac52873995d' },
      { ...text, file: 'tokenizer_config.json', bytes: 357, sha256: '3ea32220c2e21af4f0be95e2a43bdc8ac693f8c35c2255127ef680689b469461' },
    ],
  ],
}

assertModel(EMBEDDING_MODEL)
