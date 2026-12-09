/**
 * The files Echo downloads, pinned (Echo spike, 7 Dec 2026, owner's choice):
 * BlueV3 v3.0.1 fp32 on WebGPU (MIT; vocoder BigScience OpenRAIL-M; voices
 * LibriTTS-R, CC BY 4.0) and RenikudPlus int8 on WASM for Hebrew (Apache-2.0).
 * int8 BlueV3 and RenikudPlus on WebGPU were measured slower and are not used.
 */
import { assertModel, type AiModel, type AiModelSpec } from '@/ai/models'

const BLUE = { repo: 'notmax123/BlueV3-onnx', revision: 'e9fbcd90b01e0f265c176ce00533bb14fc329944' } as const

export const ECHO_BLUE = {
  durationPredictor: { ...BLUE, file: 'onnx/duration_predictor_style.onnx', bytes: 1_524_267, sha256: '46197a2c10f06e151adc6dd109082889e6aaf903c46ce25d798eebaa7b07e313', backend: 'webgpu', dtype: 'fp32' },
  textEncoder: { ...BLUE, file: 'onnx/text_encoder.onnx', bytes: 27_951_369, sha256: '9dd84651a48048dce980d9d54c11fd3c04170602fb4f9e66957c08eeee2e55ba', backend: 'webgpu', dtype: 'fp32' },
  vectorEstimator: { ...BLUE, file: 'onnx/vector_estimator.onnx', bytes: 256_556_761, sha256: '2f0e4af007f166afdc020331b863b1ea6b93c29258ae3b649f81234c1d7ad7c1', backend: 'webgpu', dtype: 'fp32' },
  vocoder: { ...BLUE, file: 'onnx/vocoder.onnx', bytes: 101_428_551, sha256: '054a700e9ef17d43de203212dca335fa2cd000cd9ca7701df49fcc544b49ccbe', backend: 'webgpu', dtype: 'fp32' },
  vocab: { ...BLUE, file: 'onnx/vocab.json', bytes: 3_382, sha256: '9cf96e595f62ea8a36d3be6724b06fb821614c2938d0724852d1a25feff5bad5', backend: 'webgpu', dtype: null },
} satisfies Record<string, AiModelSpec>

export const ECHO_RENIKUD: AiModelSpec = {
  repo: 'notmax123/RenikudPlus',
  revision: '679c56ca449d41873fb8ff7711ddf7563d28198f',
  file: 'model_int8.onnx',
  bytes: 311_605_741,
  sha256: '0337468fad56eadf5ecc7becfdf21648a4d668de41de5bc27e860141b5afcadd',
  backend: 'wasm',
  dtype: 'q8',
}

/** Voices offered, by BlueV3's file names. */
export const ECHO_VOICES = ['noa', 'adam'] as const
export type EchoVoice = (typeof ECHO_VOICES)[number]
export const ECHO_DEFAULT_VOICE: EchoVoice = 'noa'

export function voiceSpec(voice: EchoVoice): AiModelSpec {
  return { ...BLUE, file: `voices/${voice}.json`, ...VOICE_FILES[voice], backend: 'webgpu', dtype: null }
}
const VOICE_FILES: Record<EchoVoice, Pick<AiModelSpec, 'bytes' | 'sha256'>> = {
  noa: { bytes: 287_992, sha256: '34fea6e7746dc16399640604c8de87564bd759659ee91c536c1d30a3e9bab49d' },
  adam: { bytes: 288_306, sha256: '6b296fe8cb515aca19c5e6accdfc755fe9450867cdd2c4a223414b8e7a734d03' },
}

/** BlueV3's operating point (`tts.json` blue_release.inference). */
export const ECHO_FLOW_STEPS = 8
export const ECHO_CFG_SCALE = 4
export const ECHO_SAMPLE_RATE = 44_100
/** Samples per latent frame: base_chunk_size 512 × chunk_compress_factor 6. */
export const ECHO_LATENT_FRAME = 3_072
/** Latent channels: latent_dim 24 × chunk_compress_factor 6. */
export const ECHO_LATENT_CHANNELS = 144
/** Silence between chunks (`join_silence_s`). */
export const ECHO_JOIN_SILENCE_S = 0.1

/** The speech model, one variant per voice: a narration loads one voice. */
export const BLUE_MODEL: AiModel = {
  id: 'bluev3',
  name: 'BlueV3',
  use: 'Read aloud',
  credit: 'Voices Noa and Adam trained on LibriTTS-R (CC BY 4.0)',
  /** Measured 8 Dec 2026, GTX 1650: sentences up to 14 s. */
  vramMB: 570,
  variants: ECHO_VOICES.map((voice) => [...Object.values(ECHO_BLUE), voiceSpec(voice)]),
}

/** Adds Hebrew vowels; loaded only for Hebrew text. */
const RENIKUD_MODEL: AiModel = {
  id: 'renikud-plus',
  name: 'RenikudPlus (Hebrew)',
  use: 'Read aloud in Hebrew',
  vramMB: null,
  variants: [[ECHO_RENIKUD]],
}

export const ECHO_MODELS: readonly AiModel[] = [BLUE_MODEL, RENIKUD_MODEL]

ECHO_MODELS.forEach(assertModel)
