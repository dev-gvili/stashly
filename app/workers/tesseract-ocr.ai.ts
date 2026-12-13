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
 * core, `?url` assets), like ONNX Runtime's WASM. The language data is one
 * pinned npm release of `@tesseract.js-data/<lang>` (best_int), fetched from
 * jsDelivr: 3.5 MB for both languages, once. Like every model file it is
 * checked by size and SHA-256 before use (`ensureCheckedData`), then kept in
 * the IndexedDB store tesseract.js reads, which never fetches data itself.
 */
import type { AiModelUse } from '@/ai/results'
import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'

/** Ends the worker after this long without a page, freeing its memory. */
export const TESSERACT_IDLE_RELEASE_MS = 60_000

/** The npm release of `@tesseract.js-data/<lang>` the data is pinned to. */
const DATA_VERSION = '1.0.0'

interface LanguageData {
  lang: string
  /** The `.gz` file as downloaded. */
  bytes: number
  sha256: string
  /** The file unpacked, as stored and read by tesseract.js. */
  unpackedBytes: number
  unpackedSha256: string
}

/**
 * Hebrew first: the page reached Tesseract because PaddleOCR couldn't read its
 * script. Sizes and hashes read from the npm tarballs of release 1.0.0.
 */
const LANGUAGE_DATA: readonly LanguageData[] = [
  {
    lang: 'heb',
    bytes: 580_576,
    sha256: '9c70b524200dae77fb25e3567566eee600ccbcae9aeb89722990ccae0e84e805',
    unpackedBytes: 1_074_644,
    unpackedSha256: 'a95d74d445e9bbb772a3572b4f01741309b3ab2c015773ef6fe7f25829c2dd0b',
  },
  {
    lang: 'eng',
    bytes: 2_952_873,
    sha256: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',
    unpackedBytes: 5_199_098,
    unpackedSha256: '5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747',
  },
]

const LANGUAGES = LANGUAGE_DATA.map(({ lang }) => lang)

const dataFile = (lang: string) => `4.0.0_best_int/${lang}.traineddata.gz`
const dataUrl = (lang: string) => `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}@${DATA_VERSION}/${dataFile(lang)}`

/** The language data tesseract.js loads, at its pinned release. */
export const TESSERACT_FILES: AiModelUse[] = LANGUAGES.map((lang) => ({
  repo: `@tesseract.js-data/${lang}`,
  revision: DATA_VERSION,
  file: dataFile(lang),
  dtype: null,
  backend: 'wasm',
}))

/** What the language data weighs to download (heb + eng). */
export const TESSERACT_DOWNLOAD_BYTES = LANGUAGE_DATA.reduce((sum, { bytes }) => sum + bytes, 0)

/** The key tesseract.js reads a language's data under (`<cachePath>/<lang>.traineddata`). */
const dataKey = (lang: string) => `./${lang}.traineddata`
const DATA_KEYS = LANGUAGES.map(dataKey)

/**
 * Runs `use` on the store tesseract.js keeps its language data in (idb-keyval's
 * default one). Null when there is no such store, or it can't be read.
 *
 * @param options.create - Make the store when there is none, as idb-keyval would.
 */
function withDataStore<T>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<T>[],
  { create = false }: { create?: boolean } = {}
): Promise<T[] | null> {
  return new Promise((resolve) => {
    const opening = indexedDB.open('keyval-store')
    opening.onupgradeneeded = () => {
      if (create) opening.result.createObjectStore('keyval')
      // Otherwise don't leave an empty database: idb-keyval would never add its store.
      else opening.transaction?.abort()
    }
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

/** Whether `bytes` is the file with this size and SHA-256. */
async function isFile(bytes: Uint8Array<ArrayBuffer>, size: number, sha256: string): Promise<boolean> {
  if (bytes.byteLength !== size) return false
  // Missing in an insecure context; the size is all that can be checked there, as in `model-cache.ts`.
  if (!globalThis.crypto?.subtle) return true
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('') === sha256
}

/**
 * Downloads one language's pinned file and unpacks it.
 *
 * @throws When the download fails, or the file or its contents aren't the pinned ones.
 */
async function downloadLanguage({ lang, bytes, sha256, unpackedBytes, unpackedSha256 }: LanguageData) {
  const url = dataUrl(lang)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const packed = new Uint8Array(await response.arrayBuffer())
  if (!(await isFile(packed, bytes, sha256))) throw new Error(`${dataFile(lang)} failed its size or SHA-256 check`)
  const unpacked = new Uint8Array(
    await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  )
  if (!(await isFile(unpacked, unpackedBytes, unpackedSha256))) throw new Error(`${lang}.traineddata failed its SHA-256 check`)
  return unpacked
}

/**
 * Makes sure the stored language data is the pinned release: what is missing,
 * or isn't that file, is downloaded, checked and stored unpacked, as
 * tesseract.js stores it. Data stored before the pin is kept when it matches.
 *
 * @throws When a download fails its check, or the data can't be stored.
 */
async function ensureCheckedData(): Promise<void> {
  const stored = await withDataStore<unknown>('readonly', (store) => DATA_KEYS.map((key) => store.get(key)))
  const checks = await Promise.all(
    LANGUAGE_DATA.map(async (data, index) => {
      const bytes = stored?.[index]
      return bytes instanceof Uint8Array && (await isFile(bytes as Uint8Array<ArrayBuffer>, data.unpackedBytes, data.unpackedSha256))
    })
  )
  const missing = LANGUAGE_DATA.filter((_, index) => !checks[index])
  if (missing.length === 0) return
  const files = await Promise.all(missing.map(downloadLanguage))
  const written = await withDataStore(
    'readwrite',
    (store) => missing.map(({ lang }, index) => store.put(files[index], dataKey(lang))),
    { create: true }
  )
  if (!written) throw new Error('The browser could not store the language data')
}

/**
 * Fetches the language data, checks it and stores it.
 *
 * @throws When it can't be fetched, isn't the pinned file, or can't be stored.
 */
export async function downloadTesseractData(): Promise<void> {
  await ensureCheckedData()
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
    await ensureCheckedData()
    const worker = await createWorker(LANGUAGES, OEM.LSTM_ONLY, {
      workerPath,
      corePath,
      // The worker script is our own asset: load it directly, not via a blob URL.
      workerBlobURL: false,
      // Read the data `ensureCheckedData` just checked, and never write over it.
      cacheMethod: 'readOnly',
      // Should that data be deleted meanwhile, tesseract.js would fetch its own,
      // unchecked copy from `langPath`. `fetch` refuses this one, so it fails instead.
      langPath: 'about:blank',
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
