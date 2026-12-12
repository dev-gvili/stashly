/**
 * The files Earmark downloads, pinned (model test 11 Dec 2026, owner's pick 12
 * Dec; `docs/measurements/earmark-model-test-2026-12-11.md`):
 *
 * - CLAP A (`Xenova/clap-htsat-unfused`, Apache-2.0 from LAION): HTSAT audio
 *   and RoBERTa text towers in one 512-d space. Audio fp16 on WebGPU, q8 on
 *   WASM where WebGPU or `shader-f16` is missing; text q8 on WASM, so a search
 *   never takes GPU budget from OCR or embeddings.
 * - OPUS-MT tc-big Hebrew→English (CC BY 4.0, Helsinki-NLP), q8 on WASM: CLAP's
 *   text side reads only English, so a Hebrew query is translated first. Only
 *   the query; the index is the same for every language. Expected to be
 *   replaced by one many-to-many translator (`docs/local-ai-features.md`,
 *   feature 3), so nothing outside the query path may depend on it.
 *
 * Weights carry the SHA-256 Hugging Face lists at the commit. The small files
 * kept in Git were checked in the browser by their Git blob id, and their
 * SHA-256 is what that check reported (every run of the model test).
 */
import { assertModel, type AiModel, type AiModelSpec } from '@/ai/models'
import { EARMARK_VECTOR_DIM } from '@/utils/earmark'

const CLAP = { repo: 'Xenova/clap-htsat-unfused', revision: 'c28f2883575e590e04d3146ff0713c2448d691ba' } as const
const TC_BIG = { repo: 'sivelsguy/opus-mt-tc-big-he-en-onnx', revision: '12ea8a2c09c6b445b616ecc601ec74a86086bb15' } as const

const clapConfig = (file: string, bytes: number, sha256: string): AiModelSpec => ({ ...CLAP, file, bytes, sha256, backend: 'wasm', dtype: null })

/** Every small file the CLAP loads read, as the model test declared them. */
const CLAP_CONFIGS: readonly AiModelSpec[] = [
  clapConfig('config.json', 699, '39c6d90fe29cf2cce650dd5c92c38a1e35b130d9ce0bb98585222ad687ad979b'),
  clapConfig('preprocessor_config.json', 541, '9739f58296aa6f9ac18008fd0150fb2649bc554985fbde86d0a4041c882ac753'),
  clapConfig('tokenizer.json', 2_108_774, 'dc239041d98de27ffc3975473a1a23e3db4c937b23c138c38bbc66588bd247e5'),
  clapConfig('tokenizer_config.json', 1_392, '2c964a338683aec3695ea37687271e75b40905233f5d2a5bbb9be8cb40c4d0a0'),
  clapConfig('special_tokens_map.json', 280, '06e405a36dfe4b9604f484f6a1e619af1a7f7d09e34a8555eb0b77b66318067f'),
]

export const CLAP_AUDIO_FP16: AiModelSpec = {
  ...CLAP,
  file: 'onnx/audio_model_fp16.onnx',
  bytes: 60_414_065,
  sha256: '65963cfa5e903e0a8df475137252d618663df88ecf0b55a3fb327e6c1ca63a97',
  backend: 'webgpu',
  dtype: 'fp16',
}

export const CLAP_AUDIO_Q8: AiModelSpec = {
  ...CLAP,
  file: 'onnx/audio_model_quantized.onnx',
  bytes: 34_301_667,
  sha256: '3fcff2c8824e7bcb83a983f2a49edab3b60cbcf4872ac70efee517355173bd1f',
  backend: 'wasm',
  dtype: 'q8',
}

export const CLAP_TEXT_Q8: AiModelSpec = {
  ...CLAP,
  file: 'onnx/text_model_quantized.onnx',
  bytes: 126_603_263,
  sha256: '1a3df8b197e249816e08415fd040434c44762b2eea7eb7bf8a48a0f0bf3c14e5',
  backend: 'wasm',
  dtype: 'q8',
}

/** Indexes the sound of audio and video files. */
export const CLAP_AUDIO_MODEL: AiModel = {
  id: 'clap-htsat-unfused-audio',
  name: 'CLAP (sounds)',
  use: 'Sound search: indexing audio and video',
  /**
   * The peak of WebGPU buffers the model created over 514 s of audio, 11 Dec
   * 2026, GTX 1650 (55 MB after load). Not yet the GPU process counter the
   * other models declare; measured that way once the feature indexes real
   * files.
   */
  vramMB: 77,
  variants: [
    [CLAP_AUDIO_FP16, ...CLAP_CONFIGS],
    [CLAP_AUDIO_Q8, ...CLAP_CONFIGS],
  ],
}

/** Turns a typed description into the same space, for searching. */
export const CLAP_TEXT_MODEL: AiModel = {
  id: 'clap-htsat-unfused-text',
  name: 'CLAP (search words)',
  use: 'Sound search: reading what you type',
  vramMB: null,
  variants: [[CLAP_TEXT_Q8, ...CLAP_CONFIGS]],
}

const tcBig = (file: string, bytes: number, sha256: string, dtype: AiModelSpec['dtype']): AiModelSpec => ({ ...TC_BIG, file, bytes, sha256, backend: 'wasm', dtype })

/** Hebrew queries to English. Loaded only for a query in Hebrew script. */
export const TRANSLATOR_HE_EN_MODEL: AiModel = {
  id: 'opus-mt-tc-big-he-en',
  name: 'OPUS-MT Hebrew to English',
  use: 'Sound search in Hebrew',
  credit: 'OPUS-MT tc-big he-en by Helsinki-NLP (CC BY 4.0)',
  vramMB: null,
  variants: [
    [
      tcBig('onnx/encoder_model_quantized.onnx', 138_724_310, 'ce843cbb8abbf79ed08a4918b69be5bf8de8046148ed8f5e1dbcee56bf76893d', 'q8'),
      tcBig('onnx/decoder_model_merged_quantized.onnx', 226_519_278, '2d00a33f3dcb02bde2dcefb544da8a9783e23ed5fd41db6ab033513e31a6204c', 'q8'),
      tcBig('config.json', 1_076, '1683ad5411d493dd6a912b64a23b05a66685b8b0857968783ded5d69a5caefc9', null),
      tcBig('generation_config.json', 301, '178cc4339ea8866ac2ff9e1f20fb609786db7af6bee92824e9cdb26f6648bfb5', null),
      tcBig('tokenizer.json', 2_180_219, '07a1377d76bec5108d7c4edff408695d02c5374b3646f8b7e1634be4b1ec9291', null),
      tcBig('tokenizer_config.json', 337, 'a762d3bfc6544225c4dd9940cd2d4e33330be65caf3bb339229e2b3564ce6cd5', null),
    ],
  ],
}

export const EARMARK_MODELS: readonly AiModel[] = [CLAP_AUDIO_MODEL, CLAP_TEXT_MODEL, TRANSLATOR_HE_EN_MODEL]

/** CLAP's audio input rate. */
export const EARMARK_SAMPLE_RATE = 48_000
/** One embedded moment, and the step between moments (model test settings). */
export const EARMARK_WINDOW_SECONDS = 10
export const EARMARK_HOP_SECONDS = 5
/** CLAP's projection size; the `AudioMoment.vector` column's width. */
export const EARMARK_DIMS = EARMARK_VECTOR_DIM

EARMARK_MODELS.forEach(assertModel)
