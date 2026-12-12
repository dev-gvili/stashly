/**
 * Browser-side sound indexing for Earmark: the main-thread client of
 * `earmark.worker.ts`, which reads a file's sound and embeds it with CLAP.
 *
 * Each batch (about two minutes of sound) is one `'background'` job on the
 * shared `ai-queue`, so a long recording never holds the GPU: a search query
 * waiting between two batches goes first, and OCR or captions take turns.
 * Saving a batch happens outside the job, so the queue doesn't wait on the
 * network.
 *
 * Runs everywhere WASM does: fp16 on WebGPU where the adapter has
 * `shader-f16`, q8 on the CPU otherwise. A worker that reports any error, or
 * crashes, is ended; the next batch starts a fresh one on a fresh GPU device.
 * After 60 s unused the worker is ended too, which gives back its GPU memory.
 */
import { detectAiDevice } from '@/ai/capabilities'
import { UnsupportedAudioError } from '@/ai/features/earmark/audio-stream'
import { sourceIsStale } from '@/ai/features/earmark/api'
import { CLAP_AUDIO_MODEL } from '@/ai/features/earmark/models'
import {
  modelUnavailableReason,
  runnableFiles,
  type AiModelSpec,
  type AiUnavailableReason,
} from '@/ai/models'
import { createDebouncer } from '@/utils/debounce'
import {
  enqueue,
  gpuModelEnded,
  type AiPriority,
  type GpuModel,
} from './ai-queue'
import type {
  EarmarkMoment,
  EarmarkRequest,
  EarmarkResponse,
  EarmarkSource,
} from './earmark.worker'

export type { EarmarkMoment, EarmarkSource }

/** How long the model stays loaded after its last batch. Same as the other models. */
export const EARMARK_IDLE_RELEASE_MS = 60_000

export type IndexSoundsResult =
  | {
      status: 'indexed'
      /** Moments embedded and handed to `onBatch`. */
      moments: number
      /** Windows left out as silence. */
      silent: number
      /** The weight file and configs that ran. */
      files: readonly AiModelSpec[]
      totalMs: number
    }
  | { status: 'unavailable'; reason: AiUnavailableReason }

// ── Worker client ─────────────────────────────────────────────────────────

type Reply = Extract<EarmarkResponse, { type: 'batch' | 'closed' }>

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
  id: CLAP_AUDIO_MODEL.id,
  vramMB: CLAP_AUDIO_MODEL.vramMB!,
  release: () =>
    worker && endWorker(worker, new Error('Earmark model ended to make room')),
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
  const started = new Worker(new URL('./earmark.worker.ts', import.meta.url), {
    type: 'module',
  })
  started.onmessage = (event: MessageEvent<EarmarkResponse>) => {
    const message = event.data
    const request = pending.get(message.id)
    if (!request) return
    if (message.type === 'progress') {
      request.onProgress?.(message.progress)
      return
    }
    pending.delete(message.id)
    if (message.type === 'batch' || message.type === 'closed') {
      request.resolve(message)
      return
    }
    if (message.type === 'unsupported') {
      // The file, not the model: the worker stays.
      request.reject(new UnsupportedAudioError(message.message))
      return
    }
    // Any other error ends the worker: after a GPU reset ONNX Runtime in that
    // worker never recovers, and not every such error names the device.
    const err = new Error(message.message)
    request.reject(err)
    endWorker(started, err)
  }
  started.onerror = (event) => {
    endWorker(started, new Error(`Earmark worker failed: ${event.message}`))
  }
  worker = started
  return started
}

function ask(
  request: EarmarkRequest,
  onProgress?: (progress: unknown) => void
): Promise<Reply> {
  const target = getWorker()
  return new Promise<Reply>((resolve, reject) => {
    pending.set(request.id, { resolve, reject, onProgress })
    target.postMessage(request)
  })
}

/**
 * Ends the Earmark worker and frees its GPU memory. Runs as a `'background'`
 * queue job, so it never ends the worker under a running batch.
 *
 * @param options.onlyIfIdle - Set by the idle timer: skip if a batch ran
 *   while this job waited.
 */
export async function releaseEarmarkModel(
  options: { onlyIfIdle?: boolean } = {}
): Promise<void> {
  if (!options.onlyIfIdle) idleRelease.cancel()
  await enqueue(async () => {
    if (!worker) return
    if (options.onlyIfIdle && Date.now() - lastUsedAt < EARMARK_IDLE_RELEASE_MS)
      return
    lastUsedAt = 0
    endWorker(worker, new Error('Earmark model released'))
  }, 'background')
}

/**
 * Embeds the sound of one file, a batch at a time, handing each batch's
 * moments to `onBatch` before the next batch starts. Silent windows are left
 * out.
 *
 * Never throws for a browser that can't run the model: it answers
 * `{ status: 'unavailable', reason }`.
 *
 * @throws {UnsupportedAudioError} When the file's sound can't be read here.
 * @throws When the model breaks, `onBatch` throws, or `signal` aborts.
 *
 * @example
 * const result = await indexSounds({ kind: 'blob', blob: file }, {
 *   onBatch: (moments, { first }) => save(moments, { replace: first }),
 * })
 */
export async function indexSounds(
  source: EarmarkSource,
  options: {
    onBatch: (
      moments: EarmarkMoment[],
      info: { first: boolean; nextStart: number }
    ) => Promise<void>
    signal?: AbortSignal
    /** Model download progress, on first use. */
    onProgress?: (progress: unknown) => void
    /** Queue priority; `'interactive'` when someone is watching a spinner. Default `'background'`. */
    priority?: AiPriority
    /**
     * A fresh signed URL for a `url` source. Asked for before a batch once the
     * current one is {@link SOURCE_REFRESH_MS} old, so a long file outlives
     * the URL it started with.
     */
    refreshSource?: () => Promise<EarmarkSource>
  }
): Promise<IndexSoundsResult> {
  const device = await detectAiDevice()
  const files = runnableFiles(CLAP_AUDIO_MODEL, device)
  if (!files)
    return {
      status: 'unavailable',
      reason: modelUnavailableReason(CLAP_AUDIO_MODEL, device)!,
    }
  const variant = CLAP_AUDIO_MODEL.variants.indexOf(files)
  // The q8 variant runs on the CPU and takes no GPU budget.
  const onGpu = files.some(
    (file) => file.dtype !== null && file.backend === 'webgpu'
  )

  const started = performance.now()
  const streamId = crypto.randomUUID()
  let current = source
  let sourcedAt = Date.now()
  let startAt = 0
  let moments = 0
  let silent = 0
  let first = true
  try {
    for (;;) {
      options.signal?.throwIfAborted()
      const reply = await enqueue(
        async () => {
          // In the job, not before it: the queue may hold this batch a while.
          if (
            options.refreshSource &&
            sourceIsStale(current, sourcedAt, Date.now())
          ) {
            current = await options.refreshSource()
            sourcedAt = Date.now()
          }
          return ask(
            {
              type: 'embed',
              id: nextRequestId++,
              streamId,
              source: current,
              startAt,
              variant,
              wantsProgress: options.onProgress !== undefined,
            },
            options.onProgress
          )
        },
        options.priority ?? 'background',
        onGpu ? gpuModel : undefined
      )
      lastUsedAt = Date.now()
      if (reply.type !== 'batch')
        throw new Error('Earmark worker answered out of turn')
      silent += reply.silent
      if (reply.moments.length) {
        await options.onBatch(reply.moments, {
          first,
          nextStart: reply.nextStart,
        })
        moments += reply.moments.length
        first = false
      }
      if (reply.done) break
      startAt = reply.nextStart
    }
    return {
      status: 'indexed',
      moments,
      silent,
      files,
      totalMs: performance.now() - started,
    }
  } finally {
    // Ends the decoder if the run stopped early; a no-op once the stream ran out.
    if (worker)
      void ask({ type: 'close', id: nextRequestId++, streamId }).catch(() => {})
    idleRelease.call(
      () => void releaseEarmarkModel({ onlyIfIdle: true }),
      EARMARK_IDLE_RELEASE_MS
    )
  }
}
