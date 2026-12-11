/**
 * The models Earmark's model test compares (plan v2, phase 0), and the
 * Hebrew-to-English translators it can put in front of them. Test only:
 * the feature itself declares its chosen model as an `AiModel` once the test
 * has picked one.
 *
 * Each repo is pinned to a commit. A weight file (stored with Git LFS) carries
 * the SHA-256 that Hugging Face lists for it. A small file stored in Git
 * itself has no SHA-256 listed, only its Git blob id, so the test checks that
 * id and reports the file's SHA-256 for the feature's real declaration.
 * Read from the Hugging Face API on 11 Dec 2026; each value was read twice.
 */
import type { AiBackend, AiDtype } from '@/ai/models'

export interface BenchFile {
  file: string
  bytes: number
  /** Listed by Hugging Face for LFS files. */
  sha256?: string
  /** Git's blob id (SHA-1 of `blob <size>\0` + content), for files kept in Git. */
  gitSha1?: string
  dtype: AiDtype | null
  backend: AiBackend
}

export type BenchCandidateId = 'clap-a-fp16' | 'clap-a-q8' | 'clap-b-fp16' | 'clap-b-q8' | 'gemma2-q4f16' | 'gemma2-q8-audio' | 'gemma2-fp16' | 'gemma2-q4-text' | 'clap-m-q8'

export interface BenchCandidate {
  id: BenchCandidateId
  name: string
  family: 'clap' | 'gemma2'
  repo: string
  revision: string
  licence: string
  /** The rate the audio encoder expects. */
  sampleRate: 48_000 | 16_000
  /** Where the audio encoder runs. The text side is listed per file. */
  audioBackend: AiBackend
  audioDtype: AiDtype
  textDtype: AiDtype
  /**
   * A fused CLAP: its audio encoder takes four stacked mel spectrograms and an
   * `is_longer` flag, which transformers.js's CLAP feature extractor doesn't
   * build, so the worker builds them.
   */
  fusedAudio?: true
  files: readonly BenchFile[]
}

const CLAP_A = { repo: 'Xenova/clap-htsat-unfused', revision: 'c28f2883575e590e04d3146ff0713c2448d691ba' } as const
const CLAP_B = { repo: 'Xenova/larger_clap_general', revision: 'd78c3994912c441f0151a5cc44d86f6b7bf4c861' } as const
/** Multilingual text tower on LAION's htsat-fused audio, by Northlight. Read from the Hugging Face API on 11 Dec 2026; each value was read twice. */
const CLAP_M = { repo: 'northlight-ai/clap-htsat-multilingual-onnx', revision: '3fb19a238ad659b29172a38e8af8da9805618a59' } as const
const GEMMA2 = { repo: 'onnx-community/embeddinggemma-2-ONNX', revision: 'daa72c51243991dfcaf9f9137d2c573d8f7790c0' } as const

const config = (file: string, bytes: number, gitSha1: string): BenchFile => ({
  file,
  bytes,
  gitSha1,
  dtype: null,
  backend: 'wasm',
})

/** The RoBERTa text side both CLAPs share in shape; quantized, on the CPU. */
const CLAP_A_TEXT: BenchFile[] = [
  { file: 'onnx/text_model_quantized.onnx', bytes: 126_603_263, sha256: '1a3df8b197e249816e08415fd040434c44762b2eea7eb7bf8a48a0f0bf3c14e5', dtype: 'q8', backend: 'wasm' },
  config('config.json', 699, '21aedc3f9eccb0504cea9e2a68b931ca5853ce3d'),
  config('preprocessor_config.json', 541, 'e8636819eeb1b19f1e5b6f572eca1a101144062e'),
  config('tokenizer.json', 2_108_774, '15cffb1a334cf27ccef68b0b6e2bc6f74f1be219'),
  config('tokenizer_config.json', 1_392, '1a6efe5c59e166ece942ce95dad22c72f9850b78'),
  config('special_tokens_map.json', 280, 'd5698132694f4f1bcff08fa7d937b1701812598e'),
]

const CLAP_B_TEXT: BenchFile[] = [
  { file: 'onnx/text_model_quantized.onnx', bytes: 126_603_263, sha256: '045614ce697750cf8876cb965ebfad3ef2d0ae7900dda897d7569f7be86521cd', dtype: 'q8', backend: 'wasm' },
  config('config.json', 587, '69f84f65f7b4d894e1e898c36f723239474bec6c'),
  config('preprocessor_config.json', 541, 'e8636819eeb1b19f1e5b6f572eca1a101144062e'),
  config('tokenizer.json', 2_108_774, '15cffb1a334cf27ccef68b0b6e2bc6f74f1be219'),
  config('tokenizer_config.json', 1_392, '1a6efe5c59e166ece942ce95dad22c72f9850b78'),
  config('special_tokens_map.json', 964, 'b1879d702821e753ffe4245048eee415d54a9385'),
]

const clap = { family: 'clap', licence: 'Apache-2.0 (LAION upstream)', sampleRate: 48_000, textDtype: 'q8' } as const

/** Text side and configs, shared by both EmbeddingGemma 2 candidates so that only the audio encoder differs. */
const GEMMA2_TEXT: BenchFile[] = [
  { file: 'onnx/model_q4f16.onnx', bytes: 495_298, sha256: '53feeced79582d661e30adeaa9829cea90d92b1c78347e26fd123773580f71d0', dtype: 'q4f16', backend: 'webgpu' },
  { file: 'onnx/model_q4f16.onnx_data', bytes: 156_862_464, sha256: 'c39fbaa1fb4221f04beb82786a06b81999c514fd39e84fcd58ef79413c87fa56', dtype: 'q4f16', backend: 'webgpu' },
  { file: 'tokenizer.json', bytes: 32_170_510, sha256: '4d777ef5bdc1aa36227abdfb77c3e49e7b9c892d16e1b6bda41c393504828be4', dtype: null, backend: 'webgpu' },
  config('config.json', 5_031, 'b267dcb270ba41f67a8d14001bf470f23a9525fb'),
  config('preprocessor_config.json', 560, '97ebeb96191bcc96d5ea299ad16c2952eb9e36c9'),
  config('processor_config.json', 1_788, '63043a5a2fd2e25a2fc5336fcdaf24e515d12289'),
  config('tokenizer_config.json', 1_599, 'a9afd12fb3ca2c418fd405320ace85ad46748d03'),
  config('chat_template.jinja', 1_016, '8df4ab8961aa08b66b470c5adbdc51374aabb63b'),
]

export const BENCH_CANDIDATES: readonly BenchCandidate[] = [
  {
    ...clap,
    ...CLAP_A,
    id: 'clap-a-fp16',
    name: 'CLAP A (htsat-unfused), fp16 audio on the GPU',
    audioBackend: 'webgpu',
    audioDtype: 'fp16',
    files: [
      { file: 'onnx/audio_model_fp16.onnx', bytes: 60_414_065, sha256: '65963cfa5e903e0a8df475137252d618663df88ecf0b55a3fb327e6c1ca63a97', dtype: 'fp16', backend: 'webgpu' },
      ...CLAP_A_TEXT,
    ],
  },
  {
    ...clap,
    ...CLAP_A,
    id: 'clap-a-q8',
    name: 'CLAP A (htsat-unfused), 8-bit audio on the CPU',
    audioBackend: 'wasm',
    audioDtype: 'q8',
    files: [
      { file: 'onnx/audio_model_quantized.onnx', bytes: 34_301_667, sha256: '3fcff2c8824e7bcb83a983f2a49edab3b60cbcf4872ac70efee517355173bd1f', dtype: 'q8', backend: 'wasm' },
      ...CLAP_A_TEXT,
    ],
  },
  {
    ...clap,
    ...CLAP_B,
    id: 'clap-b-fp16',
    name: 'CLAP B (larger general), fp16 audio on the GPU',
    audioBackend: 'webgpu',
    audioDtype: 'fp16',
    files: [
      { file: 'onnx/audio_model_fp16.onnx', bytes: 143_432_227, sha256: '7331cfbef5e9b7eec56e489c93737556f5e22c8abf8978280f0ad38c4b2b1ed1', dtype: 'fp16', backend: 'webgpu' },
      ...CLAP_B_TEXT,
    ],
  },
  {
    ...clap,
    ...CLAP_B,
    id: 'clap-b-q8',
    name: 'CLAP B (larger general), 8-bit audio on the CPU',
    audioBackend: 'wasm',
    audioDtype: 'q8',
    files: [
      { file: 'onnx/audio_model_quantized.onnx', bytes: 78_155_433, sha256: '320b831d0043d36aa8cfad0f36b64b7c597fa9ff01a5a9b505e37632923cf9ac', dtype: 'q8', backend: 'wasm' },
      ...CLAP_B_TEXT,
    ],
  },
  {
    ...GEMMA2,
    id: 'gemma2-q4f16',
    name: 'EmbeddingGemma 2, q4f16 audio and text on the GPU',
    family: 'gemma2',
    licence: 'Apache-2.0',
    sampleRate: 16_000,
    audioBackend: 'webgpu',
    audioDtype: 'q4f16',
    textDtype: 'q4f16',
    files: [
      { file: 'onnx/audio_encoder_q4f16.onnx', bytes: 252_538, sha256: 'e61ee0d27a4ee2b13cfa4f6492d6bc9e18d23f998992b31e9c7355be6c028d58', dtype: 'q4f16', backend: 'webgpu' },
      { file: 'onnx/audio_encoder_q4f16.onnx_data', bytes: 170_348_800, sha256: '356991f24ed4daee4728997a71fe11b72ebf5c053410ac29c7ce27d0f3fc7655', dtype: 'q4f16', backend: 'webgpu' },
      ...GEMMA2_TEXT,
    ],
  },
  {
    ...GEMMA2,
    id: 'gemma2-q8-audio',
    name: 'EmbeddingGemma 2, q8 audio (as the model card advises) and q4f16 text on the GPU',
    family: 'gemma2',
    licence: 'Apache-2.0',
    sampleRate: 16_000,
    audioBackend: 'webgpu',
    audioDtype: 'q8',
    textDtype: 'q4f16',
    files: [
      { file: 'onnx/audio_encoder_quantized.onnx', bytes: 249_330, sha256: '04a9a9094ba76fb169e4c69be45a4b621580188654d6be59eab860eadcd42d3c', dtype: 'q8', backend: 'webgpu' },
      { file: 'onnx/audio_encoder_quantized.onnx_data', bytes: 340_058_624, sha256: 'aa6361d898e1f1d6303f8dd2b5fabf4fd3629e15fd709e9cb06ac5cb9416a030', dtype: 'q8', backend: 'webgpu' },
      ...GEMMA2_TEXT,
    ],
  },
  {
    ...GEMMA2,
    id: 'gemma2-fp16',
    name: 'EmbeddingGemma 2, fp16 audio and text on the GPU',
    family: 'gemma2',
    licence: 'Apache-2.0',
    sampleRate: 16_000,
    audioBackend: 'webgpu',
    audioDtype: 'fp16',
    textDtype: 'fp16',
    files: [
      { file: 'onnx/audio_encoder_fp16.onnx', bytes: 211_381, sha256: '06237e04855d57053c3880f70f2575016dec1b1ce22f262fa76c6bd010616799', dtype: 'fp16', backend: 'webgpu' },
      { file: 'onnx/audio_encoder_fp16.onnx_data', bytes: 586_694_912, sha256: '3a9417444f3cb7bb868525b66859cc1d4b7a00128ea0b111f7aee2843739cd3b', dtype: 'fp16', backend: 'webgpu' },
      { file: 'onnx/model_fp16.onnx', bytes: 425_780, sha256: 'a49e227d7e0e5f4ee606d79879d084264366367bc6318f344ab179e35d4fd6a4', dtype: 'fp16', backend: 'webgpu' },
      { file: 'onnx/model_fp16.onnx_data', bytes: 542_085_120, sha256: 'b9dbe09415d77c8686ba6e216a244086f4ada1608238c13f2bfaa587ba627207', dtype: 'fp16', backend: 'webgpu' },
      // The tokenizer and configs, without GEMMA2_TEXT's q4f16 weights.
      ...GEMMA2_TEXT.filter(({ dtype }) => dtype === null),
    ],
  },
  {
    ...GEMMA2,
    id: 'gemma2-q4-text',
    name: "EmbeddingGemma 2, q8 audio and q4 text on the GPU (the model card's dtype example)",
    family: 'gemma2',
    licence: 'Apache-2.0',
    sampleRate: 16_000,
    audioBackend: 'webgpu',
    audioDtype: 'q8',
    textDtype: 'q4',
    files: [
      { file: 'onnx/audio_encoder_quantized.onnx', bytes: 249_330, sha256: '04a9a9094ba76fb169e4c69be45a4b621580188654d6be59eab860eadcd42d3c', dtype: 'q8', backend: 'webgpu' },
      { file: 'onnx/audio_encoder_quantized.onnx_data', bytes: 340_058_624, sha256: 'aa6361d898e1f1d6303f8dd2b5fabf4fd3629e15fd709e9cb06ac5cb9416a030', dtype: 'q8', backend: 'webgpu' },
      { file: 'onnx/model_q4.onnx', bytes: 490_742, sha256: 'f9eeba97acddf139b8ee2ddf04bc30dceafa88de93fadf74d7644e0d61a477a9', dtype: 'q4', backend: 'webgpu' },
      { file: 'onnx/model_q4.onnx_data', bytes: 174_028_800, sha256: 'c3975f2d1ab7a1878ae31a7d7a9b7804a827aff3800b60dfceafce21cac3df49', dtype: 'q4', backend: 'webgpu' },
      ...GEMMA2_TEXT.filter(({ dtype }) => dtype === null),
    ],
  },
  {
    ...clap,
    ...CLAP_M,
    id: 'clap-m-q8',
    name: 'Multilingual CLAP (htsat-fused), compact audio on the GPU',
    licence: 'Apache-2.0',
    audioBackend: 'webgpu',
    // The compact exports: fp16 weights cast up on load for the audio, int8 embeddings and fp16 encoder for the text
    audioDtype: 'q8',
    fusedAudio: true,
    files: [
      { file: 'onnx/audio_model_quantized.onnx', bytes: 58_549_484, sha256: '69024c3372f00e6083c7911ddc6f3d4bca5953ccb172bd958d81f31630837baa', dtype: 'q8', backend: 'webgpu' },
      { file: 'onnx/text_model_quantized.onnx', bytes: 231_782_310, sha256: 'bac42f13ecc73bc1c428d5279def5f332e03dfaf1a586612e6030ad72101a59e', dtype: 'q8', backend: 'wasm' },
      config('config.json', 3_113, 'f491944a57c0e5f5d0618255185f50d097c06cd1'),
      config('preprocessor_config.json', 537, 'd439910a3317697a54f06ad5083af1810c27d803'),
      config('processor_config.json', 604, '5c40eff4624b67cb0b05b4aed82a64d87505c6c1'),
      config('tokenizer.json', 2_108_746, '99f518e1ee65361b4d772c6f805508dbf30cfd8b'),
      config('tokenizer_config.json', 384, '058e2e071e2a76af9dc9a10940053477ce8329d3'),
      config('special_tokens_map.json', 280, 'd5698132694f4f1bcff08fa7d937b1701812598e'),
    ],
  },
]

export type BenchTranslatorId = 'opus-tc-big-he-en' | 'opus-mul-en'

/**
 * A Hebrew-to-English model the test can put in front of a candidate's text
 * encoder: each Hebrew query is translated once and searched again in English.
 * Both are Marian models, int8 on the CPU. Read from the Hugging Face API on
 * 11 Dec 2026; each value was read twice.
 */
export interface BenchTranslator {
  id: BenchTranslatorId
  name: string
  repo: string
  revision: string
  licence: string
  files: readonly BenchFile[]
}

export const BENCH_TRANSLATORS: readonly BenchTranslator[] = [
  {
    id: 'opus-tc-big-he-en',
    name: 'OPUS-MT tc-big Hebrew to English (int8)',
    repo: 'sivelsguy/opus-mt-tc-big-he-en-onnx',
    revision: '12ea8a2c09c6b445b616ecc601ec74a86086bb15',
    // A community ONNX conversion of Helsinki-NLP/opus-mt-tc-big-he-en; the
    // licence asks for credit to Helsinki-NLP if the feature ships it.
    licence: 'CC-BY-4.0 (Helsinki-NLP upstream)',
    files: [
      { file: 'onnx/encoder_model_quantized.onnx', bytes: 138_724_310, sha256: 'ce843cbb8abbf79ed08a4918b69be5bf8de8046148ed8f5e1dbcee56bf76893d', dtype: 'q8', backend: 'wasm' },
      { file: 'onnx/decoder_model_merged_quantized.onnx', bytes: 226_519_278, sha256: '2d00a33f3dcb02bde2dcefb544da8a9783e23ed5fd41db6ab033513e31a6204c', dtype: 'q8', backend: 'wasm' },
      config('config.json', 1_076, 'f31bacc4141b0ab54d4b81b957c599309905d64b'),
      config('generation_config.json', 301, 'e769f735c2f4f18645bcfe83c739f6a0a47d5a85'),
      config('tokenizer.json', 2_180_219, 'f1b1f2bd96738f65b72fdf9532d82d3ae9a559a5'),
      config('tokenizer_config.json', 337, 'f765abe96d1856b73c6bbd9a1b5f191c6ec756ff'),
    ],
  },
  {
    id: 'opus-mul-en',
    name: 'OPUS-MT many languages to English (int8)',
    repo: 'Xenova/opus-mt-mul-en',
    revision: '72a05e47cee89c718a9db4dc70d02fef3bc39de8',
    licence: 'Apache-2.0 (Helsinki-NLP upstream)',
    files: [
      { file: 'onnx/encoder_model_quantized.onnx', bytes: 52_475_294, sha256: '5ce609a524375dbdd9c66b62b82b41abc667799022667ce424f20c245bd56925', dtype: 'q8', backend: 'wasm' },
      { file: 'onnx/decoder_model_merged_quantized.onnx', bytes: 59_785_040, sha256: '6add167a0cd3f78aa298b8f927d2e8645e33cb17df11e92967f0c5b5703c8c4d', dtype: 'q8', backend: 'wasm' },
      config('config.json', 1_390, '8eb78d90e099333fa5871c9f1deb99b65a837524'),
      config('generation_config.json', 293, '1539d3988a8fb964c3ebe374f272874301f02cf7'),
      config('tokenizer.json', 6_089_424, 'be3b3f13def8d6ebc899f71b55d86928062394f0'),
      config('tokenizer_config.json', 282, '386703f191a7fde448dd8819f8b5400a89f02967'),
    ],
  },
]

/** Each file once across all candidates and translators, for the download total. */
export function uniqueBenchFiles(candidates: readonly Pick<BenchCandidate, 'repo' | 'revision' | 'files'>[]) {
  const files = new Map<string, BenchFile & { repo: string }>()
  for (const { repo, revision, files: list } of candidates) {
    for (const file of list) files.set(`${repo}@${revision}/${file.file}`, { ...file, repo })
  }
  return [...files.values()]
}
