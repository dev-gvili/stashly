/**
 * Florence-2 base-ft (MIT), pinned. Shared by captions (`caption.worker.ts`)
 * and the Florence OCR engine (`ocr-florence.ai.ts`), so the browser keeps one
 * copy. Split by what each part is sensitive to: fp16 on the vision side, 4-bit
 * on the language side.
 */
import { assertModel, type AiModel } from '@/ai/models'

export const FLORENCE = {
  repo: 'onnx-community/Florence-2-base-ft',
  revision: 'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f',
} as const

/** The `dtype` option transformers.js takes; it picks the files listed below. */
export const FLORENCE_DTYPE = {
  embed_tokens: 'fp16',
  vision_encoder: 'fp16',
  encoder_model: 'q4',
  decoder_model_merged: 'q4',
} as const

const weights = { ...FLORENCE, backend: 'webgpu' } as const
const text = { ...FLORENCE, backend: 'webgpu', dtype: null } as const

export const CAPTION_MODEL: AiModel = {
  id: 'florence-2-base-ft',
  name: 'Florence-2 base',
  use: 'Caption images',
  /** Measured 8 Dec 2026, GTX 1650: one image; 918–1,139 as the browser's own use moved. */
  vramMB: 1_140,
  variants: [
    [
      { ...weights, file: 'onnx/vision_encoder_fp16.onnx', bytes: 183_930_536, sha256: 'a7abcd77199c5d0089cf985ede4dd8089acd84f30fb3fb1462d5930345c688b3', dtype: 'fp16' },
      { ...weights, file: 'onnx/embed_tokens_fp16.onnx', bytes: 78_780_290, sha256: 'da2607930eea5e21e4a2bd5fd069de550f1acc30316a4e8f824551a95232ba39', dtype: 'fp16' },
      { ...weights, file: 'onnx/encoder_model_q4.onnx', bytes: 30_058_778, sha256: '34b17bcf191dacb79bd482b94bad5cf1ba39bc770f6a4c9ae26f28b89c235e4b', dtype: 'q4' },
      { ...weights, file: 'onnx/decoder_model_merged_q4.onnx', bytes: 64_393_474, sha256: 'be7a2f33e65f8d65538024772fda4d1c5a7752d60a7159aadf53f9f4798b90fa', dtype: 'q4' },
      { ...text, file: 'config.json', bytes: 5_432, sha256: 'd90c22ed72eb55291f183fcd9b98ebd3bd3d92bfcffb6c7f6e1606085e793525' },
      { ...text, file: 'generation_config.json', bytes: 292, sha256: '7b8eb17bbd6cf8a07f619ad83ae03881eff05b6b9237bab89005b40e77783c29' },
      { ...text, file: 'preprocessor_config.json', bytes: 2_673, sha256: 'c892857e34a7082284983a7717717d39c9bf7e574f1f41d80d4c918c97502efa' },
      { ...text, file: 'tokenizer.json', bytes: 2_297_961, sha256: 'd69dcdb2323e124ac4f800cb9863ddccea0d7bb11e16125e8df3bd60f2f8aeac' },
      { ...text, file: 'tokenizer_config.json', bytes: 197_658, sha256: 'd8e64607233cb53b619fb46664f6cad08176c26e0e8735b2d30d888364f19600' },
    ],
  ],
}

assertModel(CAPTION_MODEL)
