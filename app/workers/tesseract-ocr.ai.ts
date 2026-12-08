/**
 * Browser-side OCR with Tesseract (tesseract.js, Apache-2.0) for the pages
 * PaddleOCR can't read: PaddleOCR has no Hebrew recognizer, so a Hebrew page
 * comes back from it as low-confidence guesses and is re-read here with the
 * Hebrew and English models.
 *
 * Replaced GLM-OCR (2 Dec 2026), which reset the GPU on this machine's NVIDIA
 * Turing again and again. Tesseract runs on the CPU in WebAssembly, in its own
 * worker, so a page can't hang the GPU or block the page. Measured on a
 * synthetic Hebrew page: 1.2 s to load both models, 277 ms for five lines.
 *
 * It is not a GPU job, so it does not go through `ai-queue`: it can't contend
 * for WebGPU, and the indexing queue already reads one page at a time.
 *
 * Its code is served from our own build (the worker script and the SIMD+LSTM
 * core, `?url` assets), like ONNX Runtime's WASM. The language data comes from
 * jsDelivr (`@tesseract.js-data/<lang>`, best_int) and tesseract.js keeps it in
 * IndexedDB, so it downloads once: about 0.6 MB for Hebrew.
 */
import type { AiModelUse } from '@/ai/results'
import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'

/** Ends the worker after this long without a page, freeing its memory. */
export const TESSERACT_IDLE_RELEASE_MS = 60_000

/** Hebrew first: the page reached Tesseract because PaddleOCR couldn't read its script. */
const LANGUAGES = ['heb', 'eng']

/** The language data tesseract.js loads. Its CDN path names no version, so none is claimed. */
export const TESSERACT_FILES: AiModelUse[] = LANGUAGES.map((lang) => ({
  repo: `@tesseract.js-data/${lang}`,
  revision: null,
  file: `4.0.0_best_int/${lang}.traineddata.gz`,
  dtype: null,
  backend: 'wasm',
}))

/**
 * Whether tesseract.js has its language data already, so a page needs no
 * download. It keeps the data with idb-keyval, in that library's default store.
 */
export function isTesseractDataStored(): Promise<boolean> {
  return new Promise((resolve) => {
    const opening = indexedDB.open('keyval-store')
    // No such database: don't leave an empty one, idb-keyval would never add its store.
    opening.onupgradeneeded = () => opening.transaction?.abort()
    opening.onerror = () => resolve(false)
    opening.onsuccess = () => {
      const db = opening.result
      const done = (stored: boolean) => {
        db.close()
        resolve(stored)
      }
      try {
        const keys = db.transaction('keyval').objectStore('keyval').getAllKeys()
        keys.onerror = () => done(false)
        keys.onsuccess = () => done(LANGUAGES.every((lang) => keys.result.includes(`./${lang}.traineddata`)))
      } catch {
        done(false)
      }
    }
  })
}

export interface TesseractPage {
  text: string
  /** Tesseract's mean word confidence, 0–1; null when it read nothing. */
  confidence: number | null
}

let workerPromise: Promise<TesseractWorker> | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null

function getWorker(): Promise<TesseractWorker> {
  workerPromise ??= (async () => {
    const startedAt = performance.now()
    const worker = await createWorker(LANGUAGES, OEM.LSTM_ONLY, {
      workerPath,
      corePath,
      // The worker script is our own asset: load it directly, not via a blob URL.
      workerBlobURL: false,
    })
    console.info(`[ocr] Tesseract (${LANGUAGES.join('+')}) ready in ${Math.round(performance.now() - startedAt)}ms`)
    return worker
  })().catch((error: unknown) => {
    // Forget a failed start, so the next page tries again.
    workerPromise = null
    throw error
  })
  return workerPromise
}

/** Ends the worker; the next page starts a fresh one. */
export async function releaseTesseract(): Promise<void> {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  const pending = workerPromise
  workerPromise = null
  if (pending) await (await pending.catch(() => null))?.terminate()
}

function scheduleRelease() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => void releaseTesseract(), TESSERACT_IDLE_RELEASE_MS)
}

/**
 * Reads one rendered page.
 *
 * @throws When the worker can't start (a model that won't download) or the
 *   page can't be read; the caller reports it and moves on.
 *
 * @example
 * const { text, confidence } = await tesseractOcrPage({ blob, pageNum: 1 }, { totalPages: 2 })
 */
export async function tesseractOcrPage(
  page: { blob: Blob; pageNum: number },
  options: { totalPages?: number } = {}
): Promise<TesseractPage> {
  const startedAt = performance.now()
  try {
    const worker = await getWorker()
    const { data } = await worker.recognize(page.blob)
    const text = data.text.trim()
    const confidence = text ? Math.round(data.confidence) / 100 : null
    console.info(
      `[ocr] tesseract page ${page.pageNum}${options.totalPages ? `/${options.totalPages}` : ''} ` +
        `in ${Math.round(performance.now() - startedAt)}ms: ${text.length} chars, ` +
        `confidence ${confidence === null ? 'n/a (no text)' : confidence.toFixed(2)}`
    )
    return { text, confidence }
  } finally {
    scheduleRelease()
  }
}
