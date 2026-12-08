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
  variants: [
    [
      { ...weights, file: 'onnx/vision_encoder_fp16.onnx', bytes: 183_930_536, dtype: 'fp16' },
      { ...weights, file: 'onnx/embed_tokens_fp16.onnx', bytes: 78_780_290, dtype: 'fp16' },
      { ...weights, file: 'onnx/encoder_model_q4.onnx', bytes: 30_058_778, dtype: 'q4' },
      { ...weights, file: 'onnx/decoder_model_merged_q4.onnx', bytes: 64_393_474, dtype: 'q4' },
      { ...text, file: 'config.json', bytes: 5_432 },
      { ...text, file: 'generation_config.json', bytes: 292 },
      { ...text, file: 'preprocessor_config.json', bytes: 2_673 },
      { ...text, file: 'tokenizer.json', bytes: 2_297_961 },
      { ...text, file: 'tokenizer_config.json', bytes: 197_658 },
    ],
  ],
}

assertModel(CAPTION_MODEL)
