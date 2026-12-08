/**
 * Scanned-PDF OCR: a PDF with no text layer is read page by page in the browser
 * (PaddleOCR by default, Tesseract for low-confidence pages) and each page's text
 * is saved and indexed for search. Runs in the indexing queue's deferred lane.
 *
 * Switched off by Settings → AI & privacy → "Read PDFs for search" (`index`).
 */
import { EMBEDDING_MODEL } from '../../embedding-model'
import { defineAiFeature } from '../../feature'
import { OCR_MODEL } from './models'
import { runOcr } from './run'

export const ocrFeature = defineAiFeature({
  id: 'ocr',
  gate: 'index',
  models: [OCR_MODEL],
  backfill: {
    id: 'ocr',
    input: 'file',
    models: [OCR_MODEL, EMBEDDING_MODEL],
    // Any page may need Tesseract. And once a tab lost the GPU, a page takes
    // about 40 s on the CPU: fine for an upload, not for a backlog.
    ready: async () => {
      const [{ canReadOnGpu }, { isTesseractDataStored }] = await Promise.all([
        import('@/workers/paddle-ocr.ai'),
        import('@/workers/tesseract-ocr.ai'),
      ])
      return canReadOnGpu() && (await isTesseractDataStored())
    },
  },
  // `needsOcr` is set by the metadata step for a PDF with no text layer.
  appliesTo: ({ needsOcr }) => needsOcr,
  run: (run) => runOcr(run),
})
