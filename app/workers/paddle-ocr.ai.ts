/**
 * Browser-side OCR with PaddleOCR PP-OCRv6 (Baidu), on ONNX Runtime Web.
 *
 * The default OCR engine. Two small models read a page: a detector finds the
 * text lines, a recognizer reads each one. About 31 MB together, against
 * the 623 MB of GLM-OCR it replaced, and each call is short.
 *
 * Its recognizer covers Chinese, Japanese, English and Latin scripts, not
 * Hebrew. The caller compares {@link PaddlePage.confidence} with
 * {@link PADDLE_FALLBACK_BELOW} and re-reads doubtful pages with Tesseract
 * (`tesseract-ocr.ai.ts`).
 *
 * The models run in `paddle-ocr.worker.ts`; this is its main-thread client.
 * Each page is one job on the shared AI queue that waits for the worker's
 * reply. A worker that reports any error, or crashes, is ended, and the next
 * page starts a fresh one with its own ONNX Runtime and WebGPU device: after a
 * GPU reset the old runtime never recovers (31 Oct 2026). A page that loses
 * the GPU is read again on the CPU, where the tab's later pages stay. Those
 * leave the AI queue alone: one took 39 to 42 s against 3 s on the GPU (8 Dec
 * 2026), and a search would wait behind it. The worker is also ended after a
 * minute without a page.
 */
import { detectAiDevice } from '@/ai/capabilities'
import { OCR_MODEL } from '@/ai/features/ocr/models'
import type { AiBackend } from '@/ai/models'
import { createDebouncer } from '@/utils/debounce'
import { enqueue, gpuModelEnded, isDeviceLostError, type GpuModel } from './ai-queue'
import type { PaddlePage, PaddleRequest, PaddleResponse, PageTiming } from './paddle-ocr.worker'

/**
 * Pixel budget for a page render. Recognition reads line crops from the full
 * render, so it gets more pixels than the vision models' 1.0M: about A4 at 150 dpi.
 * Not tuned yet; overridable with `stashly:ocr-max-pixels`.
 */
export const PADDLE_MAX_PIXELS = 2_000_000

/**
 * Page confidence below which the caller re-reads the page with Tesseract:
 * the signal that Paddle couldn't read the page, whatever the reason. It is
 * not a language guess. A text language model can't replace it (Paddle's
 * output has no Hebrew letters to judge), and a page-script model missed
 * Hebrew lines on an English page (tech-debt item 103, 3 Dec 2026).
 *
 * Measured 31 Oct 2026 with `pageConfidence` as it is now: 27 real English
 * scan pages (two PDFs) scored 0.92–0.997, the lowest a cover full of icons;
 * synthetic Hebrew pages 0.649 (Arial) and 0 (David, nothing read); Hebrew
 * mixed with Latin and digits 0.868. Set midway between 0.868 and 0.92.
 *
 * A misrouted page now costs CPU time in Tesseract. With GLM-OCR, the model
 * it replaced, it cost a GPU reset (Windows TDR) on this machine's NVIDIA
 * Turing, repeatedly. Each page logs its confidence.
 */
export const PADDLE_FALLBACK_BELOW = 0.89

/**
 * How long the models stay loaded after their last page. They held about
 * 1.1 GB of GPU memory until the tab closed before this (8 Dec 2026).
 */
export const PADDLE_IDLE_RELEASE_MS = 60_000

type Reply = Exclude<PaddleResponse, { type: 'error' }>

/** A request without its id; distributes so `read` keeps its `blob`. */
type RequestBody = PaddleRequest extends infer R ? (R extends unknown ? Omit<R, 'id' | 'backend'> : never) : never

interface PendingRequest {
  resolve: (reply: Reply) => void
  reject: (err: Error) => void
}

/** The live worker, or null before first use and after a failure. */
let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<number, PendingRequest>()
let lastUsedAt = 0
const idleRelease = createDebouncer()
/** Set once a page lost the GPU: the tab reads on the CPU from then on. */
let gpuLost = false
/** Settles when the last CPU page does: the worker reads one page at a time. */
let cpuTurn: Promise<unknown> = Promise.resolve()

/** False once this tab lost the GPU: its pages are then read on the CPU. */
export function canReadOnGpu(): boolean {
  return !gpuLost
}

const gpuModel: GpuModel = {
  id: OCR_MODEL.id,
  vramMB: OCR_MODEL.vramMB!,
  release: () => worker && endWorker(worker),
}

function failPending(err: Error) {
  for (const request of pending.values()) request.reject(err)
  pending.clear()
}

/** Ends the worker; the next request starts a fresh one. */
function endWorker(ending: Worker) {
  worker = null
  gpuModelEnded(gpuModel)
  ending.terminate()
}

function discardWorker(ending: Worker, reason: string) {
  if (worker !== ending) return
  endWorker(ending)
  console.warn(`[ocr] PaddleOCR worker restarted after: ${reason}`)
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./paddle-ocr.worker.ts', import.meta.url), {
    type: 'module',
  })
  started.onmessage = (event: MessageEvent<PaddleResponse>) => {
    const message = event.data
    const request = pending.get(message.id)
    if (!request) return
    pending.delete(message.id)
    if (message.type !== 'error') {
      request.resolve(message)
      return
    }
    request.reject(new Error(message.message))
    discardWorker(started, message.message)
  }
  started.onerror = (event) => {
    failPending(new Error(`PaddleOCR worker failed: ${event.message}`))
    discardWorker(started, event.message)
  }
  worker = started
  return started
}

/** Sends one request and waits for its reply. Only `runJob`'s jobs call it. */
function request(message: RequestBody, backend: AiBackend): Promise<Reply> {
  const target = getWorker()
  const id = nextRequestId++
  return new Promise<Reply>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    target.postMessage({ ...message, id, backend } as PaddleRequest)
  })
}

/** Ends an idle worker: as a queue job, so not under a GPU page, and not under a CPU page. */
function releaseIfIdle(): Promise<void> {
  return enqueue(async () => {
    if (worker && pending.size === 0 && Date.now() - lastUsedAt >= PADDLE_IDLE_RELEASE_MS) endWorker(worker)
  }, 'background')
}

/** Runs `job` as one queue job on the GPU. Null when the GPU is lost, now or before its turn. */
function runOnGpu<T>(job: (backend: AiBackend) => Promise<T>): Promise<{ result: T } | null> {
  return enqueue(
    async () => {
      if (!gpuLost) {
        try {
          return { result: await job('webgpu') }
        } catch (error) {
          if (!isDeviceLostError(error)) throw error
          gpuLost = true
          console.warn('[ocr] PaddleOCR lost the GPU, reading on the CPU from now on')
        }
      }
      gpuModelEnded(gpuModel)
      return null
    },
    'background',
    gpuModel,
  )
}

/** Runs `job` on the CPU once earlier CPU jobs are done, outside the AI queue. */
function runOnCpu<T>(job: (backend: AiBackend) => Promise<T>): Promise<T> {
  const turn = cpuTurn.then(() => job('wasm'))
  cpuTurn = turn.catch(() => {})
  return turn
}

/** Runs `job` on the GPU, or on the CPU without WebGPU or once the GPU is lost. */
async function runJob<T>(job: (backend: AiBackend) => Promise<T>): Promise<T> {
  try {
    const onGpu = gpuLost || !(await detectAiDevice()).webgpu ? null : await runOnGpu(job)
    return onGpu ? onGpu.result : await runOnCpu(job)
  } finally {
    lastUsedAt = Date.now()
    idleRelease.call(() => void releaseIfIdle(), PADDLE_IDLE_RELEASE_MS)
  }
}

function logLoad(loadMs: number | undefined) {
  if (loadMs !== undefined) console.info(`[ocr] PaddleOCR ready in ${loadMs}ms`)
}

/**
 * Loads both models as one job. A run calls this before its first page
 * so a model that cannot load fails the run once, not once per page.
 */
export function preloadPaddleOcr(): Promise<void> {
  return runJob(async (backend) => {
    const reply = await request({ type: 'load' }, backend)
    logLoad(reply.loadMs)
  })
}

function describe(page: PaddlePage, timing: PageTiming): string {
  const confidence = page.confidence === null ? 'n/a (no text)' : page.confidence.toFixed(3)
  return (
    `${page.text.length} chars, ${page.lines} lines, confidence ${confidence} ` +
    `(${Math.round(timing.pixels / 1000)}k px; detect ${Math.round(timing.detMs)}ms, ` +
    `recognize ${Math.round(timing.recMs)}ms for ${Math.round(timing.outMB)}MB of output, ` +
    `decode ${Math.round(timing.decodeMs)}ms)`
  )
}

/**
 * Reads one rendered page, as its own job.
 *
 * @param page - The page render (from the compute worker's `pdfPageAt`).
 * @returns The page text in reading order, its confidence and line count, and where it ran.
 *
 * @example
 * const { text, confidence } = await paddleOcrPage({ blob, pageNum: 1 }, { totalPages: 3 })
 */
export function paddleOcrPage(
  page: { blob: Blob; pageNum: number },
  options: { totalPages?: number } = {},
): Promise<PaddlePage & { backend: AiBackend }> {
  return runJob(async (backend) => {
    const startedAt = performance.now()
    const reply = await request({ type: 'read', blob: page.blob }, backend)
    if (reply.type !== 'page') throw new Error(`Unexpected PaddleOCR reply: ${reply.type}`)
    logLoad(reply.loadMs)
    console.info(
      `[ocr] paddle page ${page.pageNum}${options.totalPages ? `/${options.totalPages}` : ''} ` +
        `in ${Math.round(performance.now() - startedAt)}ms: ${describe(reply.page, reply.timing)}`,
    )
    return { ...reply.page, backend }
  })
}
