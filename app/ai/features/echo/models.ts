/**
 * The files Echo downloads, pinned (Echo spike, 7 Dec 2026, owner's choice):
 * BlueV3 v3.0.1 fp32 on WebGPU (MIT; vocoder BigScience OpenRAIL-M; voices
 * LibriTTS-R, CC BY 4.0) and RenikudPlus int8 on WASM for Hebrew (Apache-2.0).
 * int8 BlueV3 and RenikudPlus on WebGPU were measured slower and are not used.
 */
import { assertModelSpec, type AiModelSpec } from '@/ai/models'

const BLUE = { repo: 'notmax123/BlueV3-onnx', revision: 'e9fbcd90b01e0f265c176ce00533bb14fc329944' } as const

export const ECHO_BLUE = {
  durationPredictor: { ...BLUE, file: 'onnx/duration_predictor_style.onnx', bytes: 1_524_267, backend: 'webgpu' },
  textEncoder: { ...BLUE, file: 'onnx/text_encoder.onnx', bytes: 27_951_369, backend: 'webgpu' },
  vectorEstimator: { ...BLUE, file: 'onnx/vector_estimator.onnx', bytes: 256_556_761, backend: 'webgpu' },
  vocoder: { ...BLUE, file: 'onnx/vocoder.onnx', bytes: 101_428_551, backend: 'webgpu' },
  vocab: { ...BLUE, file: 'onnx/vocab.json', bytes: 3_382, backend: 'webgpu' },
} satisfies Record<string, AiModelSpec>

export const ECHO_RENIKUD: AiModelSpec = {
  repo: 'notmax123/RenikudPlus',
  revision: '679c56ca449d41873fb8ff7711ddf7563d28198f',
  file: 'model_int8.onnx',
  bytes: 311_605_741,
  backend: 'wasm',
}

/** Voices offered, by BlueV3's file names. */
export const ECHO_VOICES = ['noa', 'adam'] as const
export type EchoVoice = (typeof ECHO_VOICES)[number]
export const ECHO_DEFAULT_VOICE: EchoVoice = 'noa'

export function voiceSpec(voice: EchoVoice): AiModelSpec {
  return { ...BLUE, file: `voices/${voice}.json`, bytes: VOICE_BYTES[voice], backend: 'webgpu' }
}
const VOICE_BYTES: Record<EchoVoice, number> = { noa: 287_992, adam: 288_306 }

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

for (const spec of [...Object.values(ECHO_BLUE), ECHO_RENIKUD, ...ECHO_VOICES.map(voiceSpec)]) assertModelSpec(spec)
