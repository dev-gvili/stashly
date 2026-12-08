/**
 * Scanned-PDF OCR: a PDF with no text layer is read page by page in the browser
 * (PaddleOCR by default, Tesseract for low-confidence pages) and each page's text
 * is saved and indexed for search. Runs in the indexing queue's deferred lane.
 *
 * Switched off by Settings → AI & privacy → "Read PDFs for search" (`index`).
 */
import { defineAiFeature } from '../../feature'
import { OCR_MODEL } from './models'
import { runOcr } from './run'

export const ocrFeature = defineAiFeature({
  id: 'ocr',
  gate: 'index',
  models: [OCR_MODEL],
  // `needsOcr` is set by the metadata step for a PDF with no text layer.
  appliesTo: ({ needsOcr }) => needsOcr,
  run: (run) => runOcr(run),
})
