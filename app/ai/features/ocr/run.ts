import type { AiFeatureResult, AiFeatureRun } from '../../feature'
import type { OcrPdfPage, OcrPdfResult } from '@/utils/thumbnail-ocr'
import { recordResult, type AiModelUse } from '../../results'
import { retryAsync, SERVER_WRITE_RETRY, type RetryOptions } from '../../retry'
import { saveOcrPage, type SaveOcrPageInput, type SaveOcrPageResult } from './api'

/** What `runOcr` calls out to. Tests replace it; production uses `defaultDeps`. */
export interface OcrDeps {
  /** Reads the PDF one page at a time; `onPage` is awaited (back-pressure). */
  streamPdf: (
    file: File,
    onPage: (page: OcrPdfPage) => Promise<void> | void
  ) => Promise<OcrPdfResult>
  save: (input: SaveOcrPageInput, signal: AbortSignal) => Promise<SaveOcrPageResult>
  retry: Pick<RetryOptions, 'retries' | 'delayMs'>
  /** Called when a page could not be saved even after retries. */
  onPageLost: (itemId: string, pageNum: number, error: unknown) => void
  /** Records that the whole document was read. Until then its saved pages count as partial. */
  recordComplete: (itemId: string, models: AiModelUse[], signal: AbortSignal) => Promise<void>
}

export const defaultDeps: OcrDeps = {
  // Loaded on first use, so the OCR engines stay out of the page until a scan needs them.
  streamPdf: async (file, onPage) => (await import('@/utils/thumbnail-ocr')).streamOcrPdf(file, onPage),
  save: saveOcrPage,
  retry: SERVER_WRITE_RETRY,
  onPageLost: (itemId, pageNum, error) =>
    console.warn('[ocr] page not saved', itemId, pageNum, error),
  recordComplete: (itemId, models, signal) => recordResult({ itemId, featureId: 'ocr', models }, signal),
}

/**
 * Transcribes a scanned PDF (no text layer) page by page. Each page is saved
 * as soon as it is read and its passages are handed out for embedding, so a
 * tab closed at page 12 of 15 keeps twelve pages.
 *
 * Outcomes: `transcribed` (every page read was saved), `partial` (some page
 * could not be saved after retries; the others stay saved), `skipped`
 * (the run was stopped). A page save retries; the model does not.
 * `data` carries `{ characters, pagesSaved, pagesLost }`.
 *
 * @throws If the OCR engine or the page rendering breaks. Pages already saved stay saved.
 */
export async function runOcr(
  { itemId, file, signal, emitChunks }: AiFeatureRun,
  deps: OcrDeps = defaultDeps
): Promise<AiFeatureResult> {
  let pagesSaved = 0
  let pagesLost = 0

  const { characters, complete, models } = await deps.streamPdf(file, async (page) => {
    if (signal.aborted) return
    try {
      const saved = await retryAsync(
        () => deps.save({ itemId, pageNum: page.pageNum, text: page.text, boxes: page.boxes, models: page.models }, signal),
        { ...deps.retry, signal }
      )
      pagesSaved++
      if (saved.chunks.length > 0) emitChunks(saved.chunks)
    } catch (error) {
      if (signal.aborted) return
      pagesLost++
      deps.onPageLost(itemId, page.pageNum, error)
    }
  })

  if (signal.aborted) return { outcome: 'skipped', data: { characters, pagesSaved, pagesLost } }
  if (complete && pagesLost === 0) await deps.recordComplete(itemId, models, signal)
  return {
    outcome: pagesLost > 0 ? 'partial' : 'transcribed',
    data: { characters, pagesSaved, pagesLost },
  }
}
