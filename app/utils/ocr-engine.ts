/**
 * Which OCR implementation the upload pipeline uses.
 *
 * PaddleOCR PP-OCRv6 (~31MB, WebGPU) is the default; a page it reads with low
 * confidence (a script it has no characters for, such as Hebrew) is re-read
 * with Tesseract (Hebrew + English, CPU/WASM). Tesseract alone and Florence-2
 * (English-only, ~340MB) stay selectable, so the same document can run
 * through each and the console show the difference. GLM-OCR was removed on
 * 2 Dec 2026: it reset the GPU on this machine repeatedly.
 *
 * The preference lives in `localStorage` rather than a setting or an env var:
 * it is a developer switch, it needs to survive a reload mid-experiment, and
 * it must be changeable without a rebuild.
 *
 * @example
 * // In the browser console, then upload a PDF:
 * localStorage.setItem('stashly:ocr-engine', 'tesseract')
 *
 * @example
 * // Back to the default:
 * localStorage.removeItem('stashly:ocr-engine')
 */

export type OcrEngine =
  /** PaddleOCR PP-OCRv6, ~31MB, Tesseract for low-confidence pages. The default. */
  | 'paddle'
  /** Tesseract alone (Hebrew + English), on the CPU. */
  | 'tesseract'
  /** Florence-2 base-ft, ~340MB, English-only. */
  | 'florence'

export const OCR_ENGINE_KEY = 'stashly:ocr-engine'

const VALID: ReadonlySet<string> = new Set(['paddle', 'tesseract', 'florence'])

const DEFAULT_ENGINE: OcrEngine = 'paddle'

/** Pages read per document, whichever engine runs. */
export const OCR_MAX_PAGES = 15

/**
 * Pixel budget for a page render when the engine has none of its own
 * (Florence-2, Tesseract alone): about 1.0M px, the vision models' budget
 * (`14*14*4*1280`). PaddleOCR uses `PADDLE_MAX_PIXELS`.
 */
export const OCR_DEFAULT_MAX_PIXELS = 14 * 14 * 4 * 1280

/** The engine to use for the next OCR run. */
export function getOcrEngine(): OcrEngine {
  if (typeof window === 'undefined') return DEFAULT_ENGINE
  try {
    const stored = window.localStorage.getItem(OCR_ENGINE_KEY)
    return stored && VALID.has(stored) ? (stored as OcrEngine) : DEFAULT_ENGINE
  } catch {
    // Private mode / blocked storage — fall back rather than break uploads.
    return DEFAULT_ENGINE
  }
}

export const OCR_MAX_PIXELS_KEY = 'stashly:ocr-max-pixels'

/**
 * Pixel budget for OCR page renders, overridable at runtime, to try a budget
 * on a real document without a rebuild.
 *
 * @example
 * localStorage.setItem('stashly:ocr-max-pixels', String(3_000_000))
 */
export function getOcrMaxPixels(fallback: number): number {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(OCR_MAX_PIXELS_KEY)
    if (!raw) return fallback
    const parsed = Number(raw)
    // A nonsense override must not silently render a 1-pixel page.
    if (!Number.isFinite(parsed) || parsed < 50_000) return fallback
    return Math.trunc(parsed)
  } catch {
    return fallback
  }
}

/** Set the engine and report what will happen on the next PDF upload. */
export function setOcrEngine(engine: OcrEngine): void {
  if (typeof window === 'undefined') return
  if (!VALID.has(engine)) {
    console.error(`[ocr] unknown engine "${engine}" — use paddle | tesseract | florence`)
    return
  }
  try {
    window.localStorage.setItem(OCR_ENGINE_KEY, engine)
    console.info(
      `[ocr] engine set to "${engine}". Upload a PDF with no text layer to see it run.`,
    )
  } catch (err) {
    console.error('[ocr] could not persist engine preference', err)
  }
}
