/**
 * The page's side of `earmark-query.worker.ts`: turns the words of a sound
 * search into a CLAP text vector. One worker, started on the first sound search
 * and ended after a minute without one, which frees the text model (and the
 * translator, after a Hebrew query).
 *
 * Not an AI-queue job: the worker runs on WASM, so it takes no GPU budget and
 * never waits behind a file being indexed.
 */
import type { ModelDownload } from '@/ai/model-cache'
import { createDebouncer } from '@/utils/debounce'
import type {
  EarmarkQueryRequest,
  EarmarkQueryResponse,
  EarmarkQueryStage,
} from './earmark-query.worker'

export type { EarmarkQueryStage }

/** How long the models stay loaded after the last sound search. Same as the other models. */
export const SOUND_QUERY_IDLE_RELEASE_MS = 60_000

export interface SoundQueryVector {
  vector: Float32Array
  /** What CLAP read, when the words were translated; null when they were read as typed. */
  english: string | null
}

type Reply = Extract<EarmarkQueryResponse, { type: 'vector' }>

interface PendingRequest {
  resolve: (reply: Reply) => void
  reject: (err: Error) => void
  onProgress?: (stage: EarmarkQueryStage, progress: ModelDownload) => void
}

let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<number, PendingRequest>()
const idleRelease = createDebouncer()

function endWorker(target: Worker, err: Error) {
  for (const request of pending.values()) request.reject(err)
  pending.clear()
  if (worker === target) worker = null
  target.terminate()
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(
    new URL('./earmark-query.worker.ts', import.meta.url),
    {
      type: 'module',
    }
  )
  started.onmessage = (event: MessageEvent<EarmarkQueryResponse>) => {
    const message = event.data
    const request = pending.get(message.id)
    if (!request) return
    if (message.type === 'progress') {
      request.onProgress?.(message.stage, message.progress)
      return
    }
    pending.delete(message.id)
    if (message.type === 'vector') request.resolve(message)
    // A failed load or run ends the worker, so the next search starts clean.
    else endWorker(started, new Error(message.message))
  }
  started.onerror = (event) => {
    endWorker(
      started,
      new Error(`Sound search worker failed: ${event.message}`)
    )
  }
  worker = started
  return started
}

/**
 * The CLAP text vector for a sound search's words. Downloads the text model on
 * the first search (126.6 MB) and, for a query in Hebrew, the translator
 * (367 MB); both stay in the browser's model cache after that.
 *
 * @throws When a model can't be loaded or run, or `signal` aborts (an `AbortError`).
 */
export async function embedSoundQuery(
  text: string,
  options: {
    signal?: AbortSignal
    onProgress?: (stage: EarmarkQueryStage, progress: ModelDownload) => void
  } = {}
): Promise<SoundQueryVector> {
  const { signal, onProgress } = options
  signal?.throwIfAborted()
  const target = getWorker()
  const request: EarmarkQueryRequest = {
    type: 'embed',
    id: nextRequestId++,
    text,
    wantsProgress: Boolean(onProgress),
  }
  try {
    const reply = await new Promise<Reply>((resolve, reject) => {
      // An aborted search stops waiting; the worker finishes and its reply is dropped.
      const onAbort = () => {
        pending.delete(request.id)
        reject(signal!.reason ?? new DOMException('Aborted', 'AbortError'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      pending.set(request.id, {
        resolve: (value) => {
          signal?.removeEventListener('abort', onAbort)
          resolve(value)
        },
        reject: (err) => {
          signal?.removeEventListener('abort', onAbort)
          reject(err)
        },
        onProgress,
      })
      target.postMessage(request)
    })
    return { vector: reply.vector, english: reply.english }
  } finally {
    idleRelease.call(() => {
      if (worker && pending.size === 0)
        endWorker(worker, new Error('Sound search models released'))
    }, SOUND_QUERY_IDLE_RELEASE_MS)
  }
}
