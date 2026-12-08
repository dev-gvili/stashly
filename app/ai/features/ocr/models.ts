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

export const PADDLE_FILES = {
  det: { ...DET, file: 'inference.onnx', bytes: 9_880_512, sha256: 'd73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e', dtype: 'fp32', backend: 'webgpu' },
  rec: { ...REC, file: 'inference.onnx', bytes: 21_159_378, sha256: '5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634', dtype: 'fp32', backend: 'webgpu' },
  /** Holds the recognizer's character dictionary. */
  recConfig: { ...REC, file: 'inference.yml', bytes: 150_579, sha256: 'ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1', dtype: null, backend: 'webgpu' },
} satisfies Record<string, AiModelSpec>

const on = (backend: AiBackend): AiModelSpec[] =>
  Object.values(PADDLE_FILES).map((file) => ({ ...file, backend }))

export const OCR_MODEL: AiModel = {
  id: 'pp-ocrv6-small',
  name: 'PaddleOCR PP-OCRv6 small',
  use: 'Read PDFs for search',
  /** Measured 8 Dec 2026, GTX 1650: dense pages of a real scan. */
  vramMB: 1_410,
  variants: [on('webgpu'), on('wasm')],
}

assertModel(OCR_MODEL)
