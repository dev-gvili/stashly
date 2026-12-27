/**
 * Browser-side image captions with Florence-2 base-ft, for search and the file
 * page's description. Why Florence-2 and not a chat VLM: `caption.worker.ts`.
 *
 * This module is the main-thread client; the model runs in
 * `caption.worker.ts`. Each image is one `'background'` job on the shared
 * `ai-queue` that waits for the worker's reply, so captioning never shares
 * the GPU with OCR or a search query, and a waiting search query goes first.
 *
 * Best-effort, like OCR: without WebGPU's `shader-f16` (the vision encoder is
 * fp16) it captions nothing and says why, and the image stays findable by name.
 * A worker that reports any error, or crashes, is ended; the next image
 * starts a fresh one on a fresh GPU device. One that goes silent for
 * `CAPTION_SILENCE_MS` is ended the same way: a job that never settles would
 * hold the queue, and every later AI job in the tab, forever. After 60 s
 * unused the worker is ended too, which gives back all of its GPU memory.
 */
import { detectAiDevice } from '@/ai/capabilities'
import { CAPTION_MODEL } from '@/ai/features/caption/models'
import { modelUnavailableReason, type AiUnavailableReason } from '@/ai/models'
import { createDebouncer } from '@/utils/debounce'
import { cleanCaption } from '@/utils/caption-text'
import { enqueue, gpuModelEnded, type AiPriority, type GpuModel } from './ai-queue'
import type { CaptionRequest, CaptionResponse, CaptionTiming } from './caption.worker'

/** How long the model stays loaded after its last caption. Same as the embedding model. */
export const CAPTION_IDLE_RELEASE_MS = 60_000

/**
 * How long the worker may stay silent before it is ended. Download progress
 * counts as a sign of life, so this only has to cover loading the model and
 * writing one caption: 26 s on an Intel integrated GPU (26 Dec 2026).
 */
export const CAPTION_SILENCE_MS = 180_000

export type CaptionResult =
  /** `caption` is null when the model said too little to keep. */
  | { status: 'captioned'; caption: string | null; raw: string; timing: CaptionTiming; totalMs: number }
  | { status: 'unavailable'; reason: AiUnavailableReason }

// ── Worker client ─────────────────────────────────────────────────────────

type Reply = Extract<CaptionResponse, { type: 'result' }>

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

const gpuModel: GpuModel = {
  id: CAPTION_MODEL.id,
  vramMB: CAPTION_MODEL.vramMB!,
  release: () => worker && endWorker(worker, new Error('Caption model ended to make room')),
}

function failPending(err: Error) {
  for (const request of pending.values()) request.reject(err)
  pending.clear()
}

function endWorker(target: Worker, err: Error) {
  failPending(err)
  if (worker === target) {
    worker = null
    gpuModelEnded(gpuModel)
  }
  target.terminate()
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./caption.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = (event: MessageEvent<CaptionResponse>) => {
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
    endWorker(started, new Error(`Caption worker failed: ${event.message}`))
  }
  worker = started
  return started
}

/**
 * Ends the caption worker and frees its GPU memory. Runs as a `'background'`
 * queue job, so it never ends the worker under a running caption.
 *
 * @param options.onlyIfIdle - Set by the idle timer: skip if a caption ran
 *   while this job waited.
 */
export async function releaseCaptionModel(options: { onlyIfIdle?: boolean } = {}): Promise<void> {
  if (!options.onlyIfIdle) idleRelease.cancel()
  await enqueue(async () => {
    if (!worker) return
    if (options.onlyIfIdle && Date.now() - lastUsedAt < CAPTION_IDLE_RELEASE_MS) return
    lastUsedAt = 0
    endWorker(worker, new Error('Caption model released'))
  }, 'background')
}

/**
 * Captions one image in the caption worker, as one `'background'` AI-queue job.
 *
 * Never throws for a browser that can't caption: it answers
 * `{ status: 'unavailable', reason }`. A model or decode failure does throw.
 *
 * @param image - The uploaded file (or any Blob the browser can decode).
 * @param options.onProgress - Model download progress, on first use.
 *
 * @example
 * const result = await captionImage(file)
 * if (result.status === 'captioned' && result.caption) save(result.caption)
 */
export async function captionImage(
  image: Blob,
  options: {
    onProgress?: (progress: unknown) => void
    /** Queue priority; `'interactive'` when someone is watching a spinner. Default `'background'`. */
    priority?: AiPriority
  } = {},
): Promise<CaptionResult> {
  const reason = modelUnavailableReason(CAPTION_MODEL, await detectAiDevice())
  if (reason) return { status: 'unavailable', reason }

  try {
    return await enqueue(async () => {
      const started = performance.now()
      const target = getWorker()
      const id = nextRequestId++
      let silence: ReturnType<typeof setTimeout> | undefined
      const restartSilence = () => {
        clearTimeout(silence)
        silence = setTimeout(
          () => endWorker(target, new Error('Caption worker stopped answering')),
          CAPTION_SILENCE_MS
        )
      }
      const reply = await new Promise<Reply>((resolve, reject) => {
        pending.set(id, {
          resolve,
          reject,
          onProgress: (progress) => {
            restartSilence()
            options.onProgress?.(progress)
          },
        })
        restartSilence()
        target.postMessage({ id, image, wantsProgress: true } satisfies CaptionRequest)
      }).finally(() => clearTimeout(silence))
      lastUsedAt = Date.now()
      return {
        status: 'captioned' as const,
        caption: cleanCaption(reply.text),
        raw: reply.text,
        timing: reply.timing,
        totalMs: performance.now() - started,
      }
    }, options.priority ?? 'background', gpuModel)
  } finally {
    idleRelease.call(() => void releaseCaptionModel({ onlyIfIdle: true }), CAPTION_IDLE_RELEASE_MS)
  }
}
