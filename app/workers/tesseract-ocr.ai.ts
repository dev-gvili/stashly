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
 * IndexedDB, so it downloads once: 3.5 MB for both languages.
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

/** What the language data weighs on its CDN, read from its headers on 8 Dec 2026 (heb + eng). */
export const TESSERACT_DOWNLOAD_BYTES = 580_576 + 2_952_873

const DATA_KEYS = LANGUAGES.map((lang) => `./${lang}.traineddata`)

/**
 * Runs `use` on the store tesseract.js keeps its language data in (idb-keyval's
 * default one). Null when there is no such store, or it can't be read.
 */
function withDataStore<T>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<T>[]
): Promise<T[] | null> {
  return new Promise((resolve) => {
    const opening = indexedDB.open('keyval-store')
    // No such database: don't leave an empty one, idb-keyval would never add its store.
    opening.onupgradeneeded = () => opening.transaction?.abort()
    opening.onerror = () => resolve(null)
    opening.onsuccess = () => {
      const db = opening.result
      const done = (results: T[] | null) => {
        db.close()
        resolve(results)
      }
      try {
        const transaction = db.transaction('keyval', mode)
        const requests = use(transaction.objectStore('keyval'))
        transaction.oncomplete = () => done(requests.map((request) => request.result))
        transaction.onabort = () => done(null)
      } catch {
        done(null)
      }
    }
  })
}

/** Whether tesseract.js has its language data already, so a page needs no download. */
export async function isTesseractDataStored(): Promise<boolean> {
  const keys = (await withDataStore('readonly', (store) => [store.getAllKeys()]))?.[0] ?? []
  return DATA_KEYS.every((key) => keys.includes(key))
}

/** The stored language data in bytes. It is kept unpacked, so it's larger than its download. */
export async function tesseractStoredBytes(): Promise<number> {
  const files = await withDataStore<Uint8Array | undefined>('readonly', (store) => DATA_KEYS.map((key) => store.get(key)))
  return (files ?? []).reduce((sum, file) => sum + (file?.byteLength ?? 0), 0)
}

/**
 * Fetches the language data, by starting the worker that keeps it.
 *
 * @throws When it can't be fetched or stored.
 */
export async function downloadTesseractData(): Promise<void> {
  // A running worker may have outlived its data.
  if (!(await isTesseractDataStored())) await releaseTesseract()
  await getWorker()
  scheduleRelease()
  if (!(await isTesseractDataStored())) throw new Error('The browser could not store the language data')
}

/** Deletes the language data. A worker that is reading keeps its copy. */
export async function deleteTesseractData(): Promise<void> {
  await withDataStore('readwrite', (store) => DATA_KEYS.map((key) => store.delete(key)))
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
