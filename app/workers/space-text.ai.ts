/**
 * Main-thread client of One Space's text model (`space-text.worker.ts`).
 *
 * Every batch is one job on the shared `ai-queue`, so a waiting search goes
 * between two batches, and the batch size follows the memory this device may
 * use (`spaceBatchFor`).
 */
import { aiBudgetMB, detectAiDevice, learnedGpuBudgetMB, storedGpuMemoryGB } from '@/ai/capabilities'
import { SPACE_TEXT_MODEL } from '@/ai/space-model'
import { createDebouncer } from '@/utils/debounce'
import { spaceBatchFor, spacePassagePrompt, spaceQueryPrompt, SPACE_QUERY_VRAM_MB } from '@/utils/space'
import { enqueue, gpuModelEnded, type AiPriority, type GpuModel } from './ai-queue'
import type { SpaceTextRequest, SpaceTextResponse } from './space-text.worker'

/** As long as the model may sit unused before its memory goes back. */
export const SPACE_TEXT_IDLE_RELEASE_MS = 60_000

let worker: Worker | null = null
let nextRequestId = 1
let lastUsedAt = 0
/** Calls embedding passages now. */
let indexing = 0
const idleRelease = createDebouncer()
const pending = new Map<number, { resolve: (vectors: number[][]) => void; reject: (err: Error) => void }>()

/** `vramMB` follows the job: a search takes far less than a batch of passages. */
const gpuModel: GpuModel = {
  id: SPACE_TEXT_MODEL.id,
  vramMB: SPACE_TEXT_MODEL.vramMB!,
  release: () => worker && endWorker(worker, new Error('One Space text model ended to make room')),
}

/** Ends the worker, which frees its whole GPU device. */
function endWorker(ending: Worker, err: Error) {
  if (worker === ending) {
    for (const request of pending.values()) request.reject(err)
    pending.clear()
    worker = null
    gpuModelEnded(gpuModel)
  }
  ending.terminate()
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./space-text.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }: MessageEvent<SpaceTextResponse>) => {
    const request = pending.get(data.id)
    if (!request) return
    pending.delete(data.id)
    if (data.type === 'result') return request.resolve(data.vectors)
    const err = new Error(data.message)
    request.reject(err)
    // After a GPU error ONNX Runtime may stay broken in that worker (see
    // `paddle-ocr.ai.ts`), so the next batch starts a fresh one.
    endWorker(started, err)
  }
  started.onerror = (event) => endWorker(started, new Error(`One Space text worker failed: ${event.message}`))
  worker = started
  return started
}

/** Must run inside an AI-queue job: the worker uses the GPU. */
async function embed(prompts: string[]): Promise<number[][]> {
  const target = getWorker()
  const id = nextRequestId++
  const vectors = await new Promise<number[][]>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    target.postMessage({ id, prompts } satisfies SpaceTextRequest)
  })
  lastUsedAt = Date.now()
  return vectors
}

/** Runs prompts `size` at a time, each batch its own job. */
async function run(prompts: string[], size: number, vramMB: number, priority: AiPriority): Promise<number[][]> {
  const vectors: number[][] = []
  // The queue reads this for every job. A loaded model keeps the larger of its
  // sizes, since its buffers aren't given back until its worker ends, and so
  // does one whose batches are still waiting.
  gpuModel.vramMB = worker || indexing > 0 ? Math.max(gpuModel.vramMB, vramMB) : vramMB
  try {
    for (let start = 0; start < prompts.length; start += size) {
      const batch = prompts.slice(start, start + size)
      vectors.push(...(await enqueue(() => embed(batch), priority, gpuModel)))
    }
    return vectors
  } finally {
    idleRelease.call(() => {
      void enqueue(async () => {
        const usedSince = Date.now() - lastUsedAt < SPACE_TEXT_IDLE_RELEASE_MS
        if (worker && !usedSince) endWorker(worker, new Error('One Space text model released'))
      }, 'background')
    }, SPACE_TEXT_IDLE_RELEASE_MS)
  }
}

/**
 * Vectors for passages, any number of them, in order. Background work: a
 * search typed meanwhile goes first.
 *
 * @throws Without WebGPU. The model has no CPU variant here.
 */
export async function embedSpacePassages(passages: string[]): Promise<number[][]> {
  const device = await detectAiDevice()
  if (!device.webgpu) throw new Error('WebGPU is not available')
  const { size, vramMB } = spaceBatchFor(aiBudgetMB(device, storedGpuMemoryGB(), learnedGpuBudgetMB(device)))
  indexing++
  try {
    return await run(passages.map(spacePassagePrompt), size, vramMB, 'background')
  } finally {
    indexing--
  }
}

/**
 * The vector of one search, as typed, in Hebrew or English.
 *
 * @throws Without WebGPU.
 */
export async function embedSpaceQuery(query: string): Promise<number[]> {
  if (!(await detectAiDevice()).webgpu) throw new Error('WebGPU is not available')
  const [vector] = await run([spaceQueryPrompt(query)], 1, SPACE_QUERY_VRAM_MB, 'interactive')
  return vector!
}
