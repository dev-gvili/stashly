/**
 * Browser-side depth maps with Depth Anything V2 Small, for Parallax.
 *
 * This module is the main-thread client; the model runs in `depth.worker.ts`.
 * Each image is one job on the shared `ai-queue` that waits for the worker's
 * reply, so depth never shares the GPU with OCR, captions or a search query.
 *
 * Best-effort, like captions: without WebGPU's `shader-f16` (the q4f16 model
 * needs it) it answers `unavailable` and says why. A worker that reports any
 * error, or crashes, is ended; the next image starts a fresh one on a fresh
 * GPU device. After 60 s unused the worker is ended too, which gives back all
 * of its GPU memory.
 */
import { createDebouncer } from '@/utils/debounce'
import { enqueue, type AiPriority } from './ai-queue'
import type { DepthRequest, DepthResponse, DepthTiming } from './depth.worker'

/** How long the model stays loaded after its last image. Same as the caption model. */
export const DEPTH_IDLE_RELEASE_MS = 60_000

export type DepthUnavailableReason = 'no-webgpu' | 'no-shader-f16'

export type DepthResult =
  | {
      status: 'estimated'
      /** The depth map as a PNG, nearest = white. */
      png: Blob
      width: number
      height: number
      /** The image has no depth to show; `png` is all black and shouldn't be kept. */
      flat: boolean
      timing: DepthTiming
      totalMs: number
    }
  | { status: 'unavailable'; reason: DepthUnavailableReason }

let support: Promise<DepthUnavailableReason | null> | null = null

/**
 * Why this browser can't estimate depth, or null when it can. Asked once per tab.
 *
 * @example
 * if ((await depthUnavailableReason()) === null) await estimateDepth(file)
 */
export function depthUnavailableReason(): Promise<DepthUnavailableReason | null> {
  support ??= (async () => {
    const gpu = typeof navigator !== 'undefined' ? navigator.gpu : undefined
    if (!gpu) return 'no-webgpu'
    try {
      const adapter = await gpu.requestAdapter()
      if (!adapter) return 'no-webgpu'
      return adapter.features.has('shader-f16') ? null : 'no-shader-f16'
    } catch {
      return 'no-webgpu'
    }
  })()
  return support
}

// ── Worker client ─────────────────────────────────────────────────────────

type Reply = Extract<DepthResponse, { type: 'result' }>

interface PendingRequest {
  resolve: (reply: Reply) => void
  reject: (err: Error) => void
  onProgress?: (progress: unknown) => void
}

let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<number, PendingRequest>()
let lastUsedAt = 0
const idleRelease = createDebouncer()

function failPending(err: Error) {
  for (const request of pending.values()) request.reject(err)
  pending.clear()
}

function endWorker(target: Worker, err: Error) {
  failPending(err)
  if (worker === target) worker = null
  target.terminate()
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./depth.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = (event: MessageEvent<DepthResponse>) => {
    const message = event.data
    const request = pending.get(message.id)
    if (!request) return
    if (message.type === 'progress') {
      request.onProgress?.(message.progress)
      return
    }
    pending.delete(message.id)
    if (message.type === 'result') {
      request.resolve(message)
      return
    }
    // Any error ends the worker: after a GPU reset ONNX Runtime in that
    // worker never recovers, and not every such error names the device.
    const err = new Error(message.message)
    request.reject(err)
    endWorker(started, err)
  }
  started.onerror = (event) => {
    endWorker(started, new Error(`Depth worker failed: ${event.message}`))
  }
  worker = started
  return started
}

/**
 * Ends the depth worker and frees its GPU memory. Runs as a `'background'`
 * queue job, so it never ends the worker under a running estimate.
 *
 * @param options.onlyIfIdle - Set by the idle timer: skip if an image ran
 *   while this job waited.
 */
export async function releaseDepthModel(options: { onlyIfIdle?: boolean } = {}): Promise<void> {
  if (!options.onlyIfIdle) idleRelease.cancel()
  await enqueue(async () => {
    if (!worker) return
    if (options.onlyIfIdle && Date.now() - lastUsedAt < DEPTH_IDLE_RELEASE_MS) return
    lastUsedAt = 0
    endWorker(worker, new Error('Depth model released'))
  }, 'background')
}

/**
 * Estimates one image's depth in the depth worker, as one AI-queue job.
 *
 * Never throws for a browser that can't run it: it answers
 * `{ status: 'unavailable', reason }`. A model or decode failure does throw.
 *
 * @param image - The uploaded file (or any Blob the browser can decode).
 * @param options.onProgress - Model download progress, on first use.
 * @param options.priority - `'interactive'` when someone is watching a
 *   spinner (a button press). Default `'background'`.
 *
 * @example
 * const result = await estimateDepth(file, { priority: 'interactive' })
 * if (result.status === 'estimated' && !result.flat) show(result.png)
 */
export async function estimateDepth(
  image: Blob,
  options: {
    onProgress?: (progress: unknown) => void
    priority?: AiPriority
  } = {},
): Promise<DepthResult> {
  const reason = await depthUnavailableReason()
  if (reason) return { status: 'unavailable', reason }

  try {
    return await enqueue(async () => {
      const started = performance.now()
      const target = getWorker()
      const id = nextRequestId++
      const reply = await new Promise<Reply>((resolve, reject) => {
        pending.set(id, { resolve, reject, onProgress: options.onProgress })
        target.postMessage({
          id,
          image,
          wantsProgress: options.onProgress !== undefined,
        } satisfies DepthRequest)
      })
      lastUsedAt = Date.now()
      return {
        status: 'estimated' as const,
        png: reply.png,
        width: reply.width,
        height: reply.height,
        flat: reply.flat,
        timing: reply.timing,
        totalMs: performance.now() - started,
      }
    }, options.priority ?? 'background')
  } finally {
    idleRelease.call(() => void releaseDepthModel({ onlyIfIdle: true }), DEPTH_IDLE_RELEASE_MS)
  }
}
