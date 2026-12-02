/**
 * Main-thread client of `tripwire.worker.ts`: finds personal data in text with
 * GLiNER-PII, fp32 on WebGPU or quint8 on WASM (docs/tripwire-spike.md).
 *
 * Each text is one job on the shared AI queue that waits for the worker's
 * reply, so an interactive job never waits behind more than one chunk. A
 * worker that reports an error, or crashes, is ended and the next call starts
 * a fresh one: after a GPU reset its ONNX Runtime never recovers. If the
 * WebGPU model cannot load at all, the tab falls back to the WASM model for
 * the rest of its life. The worker is ended after a minute without use, which
 * frees its WebGPU memory.
 */
import { pickModel, type AiModelSpec } from '@/ai/models'
import type { GlinerEntity } from '@/utils/gliner'
import { enqueue, type AiPriority } from './ai-queue'
import type { TripwireRequest, TripwireResponse } from './tripwire.worker'

/** Ends the worker after this long without a request. */
export const TRIPWIRE_IDLE_RELEASE_MS = 60_000

type Reply = Extract<TripwireResponse, { type: 'entities' }>

let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<
  number,
  { resolve: (r: Reply) => void; reject: (e: Error) => void }
>()
let idleTimer: ReturnType<typeof setTimeout> | null = null
/** Set once the WebGPU model failed to load: later calls go to WASM. */
let webgpuFailed = false
let webgpuSupport: Promise<boolean> | null = null

function failPending(err: Error) {
  for (const request of pending.values()) request.reject(err)
  pending.clear()
}

function discardWorker(ending: Worker, reason: string) {
  if (worker !== ending) return
  worker = null
  ending.terminate()
  console.warn(`[tripwire] worker ended after: ${reason}`)
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./tripwire.worker.ts', import.meta.url), {
    type: 'module',
  })
  started.onmessage = (event: MessageEvent<TripwireResponse>) => {
    const message = event.data
    const request = pending.get(message.id)
    if (!request) return
    pending.delete(message.id)
    if (message.type === 'entities') {
      request.resolve(message)
      return
    }
    request.reject(new Error(message.message))
    discardWorker(started, message.message)
  }
  started.onerror = (event) => {
    failPending(new Error(`Tripwire worker failed: ${event.message}`))
    discardWorker(started, event.message)
  }
  worker = started
  return started
}

function scheduleRelease() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (worker && pending.size === 0) discardWorker(worker, 'idle')
  }, TRIPWIRE_IDLE_RELEASE_MS)
}

function send(message: Omit<TripwireRequest, 'id'>): Promise<Reply> {
  const target = getWorker()
  const id = nextRequestId++
  return new Promise<Reply>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    target.postMessage({ ...message, id } satisfies TripwireRequest)
  })
}

/** Whether this browser offers a WebGPU adapter; asked once per tab. */
function hasWebGpu(): Promise<boolean> {
  webgpuSupport ??= (async () => {
    try {
      const gpu = (
        navigator as Navigator & {
          gpu?: { requestAdapter(): Promise<unknown> }
        }
      ).gpu
      return gpu ? (await gpu.requestAdapter()) !== null : false
    } catch {
      return false
    }
  })()
  return webgpuSupport
}

/** The model this tab will run, or null when none of `models` can run here. */
export async function chooseTripwireModel(
  models: readonly AiModelSpec[]
): Promise<AiModelSpec | null> {
  return pickModel(models, { webgpu: !webgpuFailed && (await hasWebGpu()) })
}

export interface DetectResult {
  /** Offsets into `text`. */
  entities: GlinerEntity[]
  /** The model file that produced them. */
  model: AiModelSpec
}

/**
 * Runs GLiNER-PII on one text as its own AI-queue job.
 *
 * @param models - The feature's declared models, best first.
 * @returns null when no declared model can run in this browser.
 * @throws When the model fails on this text (after a WebGPU model that would
 *   not load has been retried on WASM).
 */
export async function detectEntities(
  text: string,
  models: readonly AiModelSpec[],
  {
    labels,
    threshold,
    priority = 'background',
  }: { labels: string[]; threshold: number; priority?: AiPriority }
): Promise<DetectResult | null> {
  const model = await chooseTripwireModel(models)
  if (!model) return null
  try {
    const reply = await enqueue(
      () => send({ type: 'detect', model, texts: [text], labels, threshold }),
      priority
    )
    if (reply.loadMs !== undefined) {
      console.info(
        `[tripwire] ${model.file} on ${model.backend} ready in ${reply.loadMs}ms`
      )
    }
    return { entities: reply.entities[0] ?? [], model }
  } catch (error) {
    if (model.backend !== 'webgpu' || webgpuFailed) throw error
    // The WebGPU model would not load or run: use the WASM one from now on.
    webgpuFailed = true
    console.warn('[tripwire] WebGPU model failed, falling back to WASM', error)
    return detectEntities(text, models, { labels, threshold, priority })
  } finally {
    scheduleRelease()
  }
}
