/**
 * PaddleOCR PP-OCRv6 small (Baidu's official ONNX files), pinned. The same
 * files run on WebGPU or, without it, on WASM.
 *
 * Tesseract, which re-reads low-confidence pages, isn't listed: tesseract.js
 * fetches its language data from its own npm CDN, not a Hugging Face commit.
 */
import { assertModel, type AiBackend, type AiModel, type AiModelSpec } from '@/ai/models'

const DET = {
  repo: 'PaddlePaddle/PP-OCRv6_small_det_onnx',
  revision: '28fe5895c24fd108c19eb3e8479f4ab385fbfc62',
} as const
const REC = {
  repo: 'PaddlePaddle/PP-OCRv6_small_rec_onnx',
  revision: 'b8f84f0b80c529de40b4fbb3544b84fa7233a513',
} as const

/** Bump the worker's Cache Storage name with these commits. */
export const PADDLE_FILES = {
  det: { ...DET, file: 'inference.onnx', bytes: 9_880_512, dtype: 'fp32', backend: 'webgpu' },
  rec: { ...REC, file: 'inference.onnx', bytes: 21_159_378, dtype: 'fp32', backend: 'webgpu' },
  /** Holds the recognizer's character dictionary. */
  recConfig: { ...REC, file: 'inference.yml', bytes: 150_579, dtype: null, backend: 'webgpu' },
} satisfies Record<string, AiModelSpec>

const on = (backend: AiBackend): AiModelSpec[] =>
  Object.values(PADDLE_FILES).map((file) => ({ ...file, backend }))

export const OCR_MODEL: AiModel = {
  id: 'pp-ocrv6-small',
  name: 'PaddleOCR PP-OCRv6 small',
  variants: [on('webgpu'), on('wasm')],
}

assertModel(OCR_MODEL)
