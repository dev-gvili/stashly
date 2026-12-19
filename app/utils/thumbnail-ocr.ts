/**
 * PDF OCR — recovering text from a scan that has no text layer.
 *
 * Split out of the former `thumbnail-pipeline.ts` so it can actually be code-split. Both
 * call sites already reached it through `await import()`, but while it lived in
 * the pipeline module that bought nothing: the same files import the pipeline
 * statically for the stage helpers, so rolldown reported
 * `INEFFECTIVE_DYNAMIC_IMPORT` and kept the whole thing in the main chunk.
 * These three functions are the only members anyone wants lazily, so they are
 * the only ones that moved.
 *
 * The model wrappers below were already lazy and stay that way — a session that
 * never meets a scanned PDF must never pull one in, let alone download it.
 * Keeping them behind `await import()` *inside* this module is what makes them
 * separate chunks again once this one is itself split.
 *
 * React-free, like `@/utils/thumbnail-stages`: progress rides a DOM event so a
 * caller with no component tree can still report it.
 */
import { CAPTION_MODEL } from '@/ai/features/caption/models'
import { OCR_MODEL } from '@/ai/features/ocr/models'
import { modelUse, type AiModelUse } from '@/ai/results'
import { reportAiFailure } from '@/utils/report-degraded'
import { isDeviceLostError } from '@/workers/ai-queue'
import { compute } from '@/utils/compute-worker'
import type { PageLineBox } from '@/utils/paddle-ocr'

/**
 * Recover text from a PDF that has no text layer, by rendering its pages and
 * reading them with an OCR engine (PaddleOCR, Tesseract for what it can't read).
 *
 * Best-effort by construction. A browser without WebGPU, a model that won't
 * download, a page that won't rasterize — each leaves the document indexed by
 * name and tags exactly as before, which is what it would have been anyway.
 * The failure is reported rather than swallowed so a systematically broken
 * OCR path is visible instead of looking like "this PDF just has no text".
 *
 * Rasterization goes through the compute worker (off the main thread);
 * inference runs on the main thread through the shared AI queue, matching how
 * every other model in the app is scheduled.
 */
/** One page read, with every model file the run has used so far. */
export interface OcrPdfPage {
  pageNum: number
  text: string
  models: AiModelUse[]
  /**
   * The page's lines with their boxes, when PaddleOCR read the page and the
   * boxes are known. A page Tesseract read has none: its text isn't the
   * detector's lines.
   */
  boxes?: PageLineBox[]
}

export interface OcrPdfResult {
  /** Total characters recovered across all pages. */
  characters: number
  /** Every page of the document was read: none failed, and none was past the page limit. */
  complete: boolean
  models: AiModelUse[]
}

/**
 * OCR a PDF one page at a time, handing each page's text to `onPage` as soon
 * as it exists.
 *
 * Two problems it solves:
 *
 *   • **Durability.** OCR is ~30s per page, so a 15-page scan is minutes of
 *     work. Returning one string at the end meant a closed tab at page 12 threw
 *     away all twelve. Each page is now persisted as it completes.
 *   • **Memory.** Rendering every page up front holds N decoded bitmaps while
 *     the model works through them serially. Here exactly one page is alive:
 *     rendered, transcribed, handed over, then dropped before the next.
 *
 * `onPage` is awaited, so persistence back-pressures rendering rather than
 * queueing work behind a fast producer.
 *
 * Never throws: an engine that breaks is reported and ends the run as not
 * complete, keeping the pages already handed over.
 */
export async function streamOcrPdf(
  file: File,
  onPage: (page: OcrPdfPage) => Promise<void> | void,
  options: { maxPages?: number } = {},
): Promise<OcrPdfResult> {
  const models: AiModelUse[] = []
  const used = (files: AiModelUse[]) => {
    for (const file of files) {
      if (!models.some((m) => m.repo === file.repo && m.file === file.file && m.backend === file.backend)) models.push(file)
    }
  }
  let totalChars = 0
  try {
    console.info(
      `[ocr] "${file.name}" has no text layer — streaming OCR page by page.`
    )
    const { getOcrEngine, getOcrMaxPixels, OCR_MAX_PAGES, OCR_DEFAULT_MAX_PIXELS } =
      await import('@/utils/ocr-engine')
    const engine = getOcrEngine()
    const maxPages = options.maxPages ?? OCR_MAX_PAGES

    // Tesseract loads only when used: a Paddle run whose pages all read
    // confidently never pulls it in.
    const tesseract = () => import('@/workers/tesseract-ocr.ai')
    const paddle =
      engine === 'paddle' ? await import('@/workers/paddle-ocr.ai') : null
    // A load failure goes to the outer catch and is reported once, instead of
    // every page retrying the load and failing the same way.
    if (paddle) await paddle.preloadPaddleOcr()
    // Overridable at runtime to avoid a rebuild per trial. Paddle's
    // recognizer reads line crops from the full render, and so does a
    // Tesseract re-read of the same page.
    const maxPixels = getOcrMaxPixels(
      paddle ? paddle.PADDLE_MAX_PIXELS : OCR_DEFAULT_MAX_PIXELS,
    )

    const transcribePage = async (
      blob: Blob,
      pageNum: number,
      totalPages: number,
    ): Promise<{ text: string; boxes?: PageLineBox[] }> => {
      if (engine === 'florence') {
        const { ocrImageFlorence } = await import('@/workers/ocr-florence.ai')
        const text = await ocrImageFlorence(blob)
        used(modelUse(CAPTION_MODEL.variants[0]!))
        return { text }
      }
      if (engine === 'tesseract') {
        const { tesseractOcrPage, TESSERACT_FILES } = await tesseract()
        const page = await tesseractOcrPage({ blob, pageNum }, { totalPages })
        used(TESSERACT_FILES)
        return page
      }
      if (paddle) {
        const page = await paddle.paddleOcrPage({ blob, pageNum }, { totalPages })
        used(modelUse(OCR_MODEL.variants.find((files) => files[0]!.backend === page.backend)!))
        if (
          page.confidence === null ||
          page.confidence >= paddle.PADDLE_FALLBACK_BELOW
        ) {
          return { text: page.text, boxes: page.boxes }
        }
        // Paddle couldn't read this page: typically a script it has no
        // characters for (Hebrew), which it reads as low-confidence guesses.
        // Tesseract's Hebrew and English models get the page. This is a
        // fallback signal, not a language guess: language and script models
        // were measured and rejected (tech-debt item 103).
        console.info(
          `[ocr] page ${pageNum}: PaddleOCR confidence ${page.confidence.toFixed(3)} ` +
            `< ${paddle.PADDLE_FALLBACK_BELOW}, re-reading with Tesseract`,
        )
        const { tesseractOcrPage, TESSERACT_FILES } = await tesseract()
        const reread = await tesseractOcrPage({ blob, pageNum }, { totalPages })
        used(TESSERACT_FILES)
        // Paddle's confident lines (numbers, emails, codes) that Tesseract
        // skipped stay in the page's text: a phone number in a field of its
        // own was lost this way (3 Dec 2026).
        const { linesMissingFrom } = await import('@/utils/paddle-ocr')
        const missed = linesMissingFrom(page.readLines, reread.text)
        if (missed.length === 0) return reread
        console.info(
          `[ocr] page ${pageNum}: kept ${missed.length} PaddleOCR line(s) Tesseract missed`,
        )
        return { text: [reread.text, ...missed].filter(Boolean).join('\n') }
      }
      throw new Error(`[ocr] no OCR engine for "${engine}"`)
    }

    let pageCount = Infinity
    let pagesRead = 0

    for (let pageNum = 1; pageNum <= Math.min(maxPages, pageCount); pageNum++) {
      const rendered = await compute<'pdfPageAt'>({
        kind: 'pdfPageAt',
        file,
        pageNum,
        maxPixels,
      })
      if (rendered.kind !== 'pdfPageAt' || !rendered.result) {
        console.error(`[ocr] could not render page ${pageNum} of "${file.name}"`)
        break
      }

      // Learned on the first render, which lets the loop run without a
      // separate metadata pass.
      pageCount = rendered.result.pageCount

      try {
        const { text, boxes } = await transcribePage(
          rendered.result.blob,
          pageNum,
          Math.min(maxPages, pageCount),
        )
        pagesRead++
        if (text) {
          totalChars += text.length
          // Awaited so a slow save throttles the next render rather than
          // letting rendered pages pile up behind it.
          await onPage({ pageNum, text, models: [...models], ...(boxes?.length ? { boxes } : {}) })
        }
      } catch (err) {
        // One unreadable page must not discard the pages already saved —
        // which, unlike before, are already durable on the server.
        console.error(`[ocr] page ${pageNum} failed`, err)
        // The GPU was reset under this page. Going on would reload the model
        // and risk hanging the GPU again on the next one, so stop the run.
        if (isDeviceLostError(err)) throw err
      }

      reportOcrProgress(file.name, {
        page: pageNum,
        totalPages: Math.min(maxPages, pageCount),
        charsSoFar: totalChars,
      })
    }

    reportOcrProgress(file.name, null)
    console.info(
      `[ocr] streaming done — ${totalChars} chars from "${file.name}"`
    )
    return { characters: totalChars, complete: pagesRead === pageCount, models }
  } catch (err) {
    console.error('[ocr] streaming pdf fallback failed', file.name, err)
    void reportAiFailure('ocr', err, { notice: true })
    reportOcrProgress(file.name, null)
    return { characters: totalChars, complete: false, models }
  }
}

/**
 * Broadcasts OCR progress on a DOM event.
 *
 * A custom event rather than an imported store because this module is
 * deliberately React-free (see the file header) and is also reachable from
 * contexts that have no component tree. Anything that wants to show progress
 * subscribes; nothing has to.
 */
function reportOcrProgress(
  fileName: string,
  progress: { page: number; totalPages: number; charsSoFar: number } | null,
) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent('stashly:ocr-progress', {
      detail: { fileName, progress },
    }),
  )
}
