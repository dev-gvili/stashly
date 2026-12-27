/**
 * Shared serialization for browser-side AI inference.
 *
 * All AI work runs through `@huggingface/transformers` on a single WebGPU
 * context. Concurrent inference jobs (image saliency, captioning, text
 * embedding, OCR) crash with device-lost / context-busy errors if they
 * overlap, so every consumer funnels through `enqueue` and only one job
 * touches WebGPU at a time.
 *
 * **Why this has priorities.** Serialization alone was strict FIFO, which is
 * fine when every job is short. It stops being fine once a job can be *long*:
 * OCR on a scanned PDF is a model load plus a generation pass per page —
 * minutes. A search query embedded while that runs would sit behind the whole
 * document, and the search UI would hang on "Ranking by meaning…" with no way
 * to tell it apart from a crash.
 *
 * So: FIFO within a priority, and a waiting `interactive` job goes ahead of
 * waiting `background` work. A *running* job is never preempted — WebGPU
 * gives us no way to do that — which is why long jobs are also expected to
 * enqueue in small pieces (see `ocrPages`, which enqueues per page) so there
 * are frequent yield points.
 *
 * **It also keeps loaded models inside a GPU memory budget.** A model stays in
 * memory after its job, so a job that names its `GpuModel` first makes the
 * queue end the least recently used ones until it fits. When a job stalls with
 * more loaded than ever ran well, the queue lowers the budget (`noteRun`).
 */
import {
  aiBudgetMB,
  gpuBudgetMB,
  isGpuLost,
  knownAiDevice,
  learnedGpuBudgetMB,
  learnGpuBudgetMB,
  markGpuLost,
  storedGpuMemoryGB,
} from '@/ai/capabilities'

export type AiPriority =
  /** Someone is watching a spinner. Jumps the queue. */
  | 'interactive'
  /** Upload-time pipeline work. The default. */
  | 'default'
  /** Backfills, OCR — nobody is blocked on it. */
  | 'background'

const ORDER: Record<AiPriority, number> = {
  interactive: 0,
  default: 1,
  background: 2,
}

interface Task {
  run: () => void
  priority: AiPriority
  /** Tiebreaker so equal priorities stay FIFO. */
  seq: number
}

const waiting: Task[] = []
let running = false
let nextSeq = 0

function schedule() {
  if (running || waiting.length === 0) return

  // Lowest ORDER first; `seq` keeps insertion order within a priority.
  let bestIndex = 0
  for (let i = 1; i < waiting.length; i++) {
    const a = waiting[i]
    const b = waiting[bestIndex]
    if (
      ORDER[a.priority] < ORDER[b.priority] ||
      (ORDER[a.priority] === ORDER[b.priority] && a.seq < b.seq)
    ) {
      bestIndex = i
    }
  }

  const [task] = waiting.splice(bestIndex, 1)
  running = true
  task.run()
}

/** A model as the queue sees it: how much GPU memory it takes, and how to end it. */
export interface GpuModel {
  id: string
  /** Peak GPU memory while it runs (`AiModel.vramMB`). */
  vramMB: number
  /**
   * Frees the memory by ending the model's worker: dropping a reference to an
   * ONNX Runtime session keeps its buffers. Called between queue jobs.
   */
  release: () => unknown
  /** True while it works outside the queue and must not be ended. */
  busy?: () => boolean
}

/**
 * GPU memory the loaded models may take together in this tab: the card's size
 * less 1 GB (3,000 MB for a 4 GB card, the default), and a quarter of RAM up to
 * that on an integrated GPU (`aiBudgetMB`). Every GPU client awaits `detectAiDevice` before it enqueues,
 * so the device is known here. Read for every job, so a new choice in Settings
 * applies at once. Measured 8 Dec 2026 on a GTX 1650 with about 1.8 GB free: OCR and
 * embeddings (2,734 MB) kept loaded together spilled into system memory but
 * embedded a page's text in 0.55–0.63 s, against 3.1–3.35 s when a smaller
 * budget would have reloaded the model for every page.
 */
const budgetMB = () =>
  aiBudgetMB(knownAiDevice(), storedGpuMemoryGB(), learnedGpuBudgetMB(knownAiDevice()))

/** Loaded models, least recently used first. */
const loaded: GpuModel[] = []

/** The models holding GPU memory now, least recently used first. */
export function loadedGpuModels(): readonly GpuModel[] {
  return loaded
}

/** A client calls this whenever its worker ends, for any reason. */
export function gpuModelEnded(model: GpuModel): void {
  const index = loaded.indexOf(model)
  if (index >= 0) loaded.splice(index, 1)
}

const loadedMB = () => loaded.reduce((sum, { vramMB }) => sum + vramMB, 0)

/** Ends models until `model` fits, then counts it as loaded and just used. */
function makeRoomFor(model: GpuModel) {
  gpuModelEnded(model)
  const budget = budgetMB()
  for (const other of [...loaded]) {
    if (loadedMB() + model.vramMB <= budget) break
    if (other.busy?.()) continue
    gpuModelEnded(other)
    try {
      other.release()
    } catch (error) {
      console.warn(`[ai] could not end ${other.id}`, error)
    }
  }
  loaded.push(model)
}

/**
 * A run this many times slower than the model's slowest normal one, and at least
 * this long, is a stall. Going past a GTX 1650's memory showed as one step of
 * 10.3 s against 0.42–0.97 s, 10.6 times the slowest (13 Dec 2026).
 */
const STALL_FACTOR = 8
const STALL_MIN_MS = 5_000
const RUNS_BEFORE_JUDGING = 3

/** Each model's runs so far in this tab, its loading run left out. */
const runs = new Map<string, { count: number; slowestMs: number }>()

/** The most the loaded models took together while a job ran at its normal speed. */
let ranWellMB = 0

/**
 * Compares a finished run with the same model's earlier ones. A stall with more
 * loaded than ever ran well means the card has less memory than its name says
 * (or other programs hold some), so the budget drops to what did run well.
 * It costs no GPU work: only jobs that run anyway are timed.
 */
function noteRun(model: GpuModel, ms: number) {
  const seen = runs.get(model.id) ?? { count: 0, slowestMs: 0 }
  const total = loadedMB()
  if (seen.count >= RUNS_BEFORE_JUDGING) {
    if (ms >= STALL_MIN_MS && ms > seen.slowestMs * STALL_FACTOR) {
      if (total > ranWellMB && total > gpuBudgetMB() && storedGpuMemoryGB() === null) {
        learnGpuBudgetMB(knownAiDevice(), ranWellMB)
        console.warn(`[ai] ${model.id} stalled with ${total} MB of models loaded, using less from now on`)
      }
      return
    }
    ranWellMB = Math.max(ranWellMB, total)
  }
  runs.set(model.id, { count: seen.count + 1, slowestMs: Math.max(seen.slowestMs, ms) })
}

/** WebGPU devices lost in this tab. The first loss is retried; the second ends WebGPU for the tab. */
let devicesLost = 0

/** A reset takes every device on the adapter with it, so every loaded model is dead. */
function endAllModels() {
  for (const model of loaded.splice(0)) {
    try {
      model.release()
    } catch (error) {
      console.warn(`[ai] could not end ${model.id}`, error)
    }
  }
}

/**
 * Runs one job. A GPU job whose device was lost runs once more on a fresh one
 * (each client's next request starts a new worker). A second loss in the tab
 * turns WebGPU off for it: `detectAiDevice` reports none from then on, so
 * clients step down to a WASM variant or report that they can't run, and a GPU
 * job still waiting is refused rather than allowed to hang the GPU again.
 * One retry, not more: Chrome turns GPU acceleration off after repeated GPU
 * process crashes, and Windows stops the machine after 5 resets in 60 s.
 */
async function runJob<T>(fn: () => Promise<T>, model?: GpuModel): Promise<T> {
  if (!model) return fn()
  // Reads as a lost device (`isDeviceLostError`), so clients' existing catches step down.
  if (isGpuLost()) throw new Error('WebGPU device lost earlier in this tab')
  for (;;) {
    // A model's first run also downloads and compiles it, so it isn't timed.
    const warm = loaded.includes(model)
    makeRoomFor(model)
    const startedAt = performance.now()
    try {
      const result = await fn()
      if (warm) noteRun(model, performance.now() - startedAt)
      return result
    } catch (error) {
      if (!isDeviceLostError(error)) throw error
      devicesLost++
      endAllModels()
      if (devicesLost > 1) {
        markGpuLost()
        throw error
      }
      console.warn(`[ai] WebGPU device lost under ${model.id}, running the job once more`)
    }
  }
}

/**
 * Run `fn` once the WebGPU context is free.
 *
 * @param fn The inference job.
 * @param priority Defaults to `'default'`. Pass `'interactive'` for work a
 *   user is waiting on, `'background'` for work nobody is blocked on.
 * @param model The GPU model `fn` runs, so room is made for it first. Omit for
 *   a job without one (a CPU model, a release).
 *
 * @example
 * // A search query — someone is watching a spinner.
 * const vector = await enqueue(() => embed(query), 'interactive')
 *
 * @example
 * // One page of OCR. Enqueued per page rather than per document so an
 * // interactive job never waits for more than a single page.
 * const text = await enqueue(() => transcribe(page), 'background')
 */
export function enqueue<T>(
  fn: () => Promise<T>,
  priority: AiPriority = 'default',
  model?: GpuModel
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    waiting.push({
      priority,
      seq: nextSeq++,
      run: () => {
        // A failure must settle the caller *and* free the queue — an
        // unreleased `running` flag would deadlock every later job.
        Promise.resolve()
          .then(() => runJob(fn, model))
          .then(resolve, reject)
          .finally(() => {
            running = false
            schedule()
          })
      },
    })
    schedule()
  })
}

/**
 * True when `err` says the WebGPU device is gone (a driver reset, or Windows'
 * GPU watchdog after a dispatch ran too long).
 *
 * A lost device never comes back, and every model session created on it fails
 * the same way from then on. A consumer that caches a model must drop it on
 * this error so the next job builds one on a fresh device.
 *
 * @example
 * isDeviceLostError(new Error("Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost.")) // true
 */
export function isDeviceLostError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /device\]?\s+(?:is|was|has been)\s+lost|device[- ]lost|DXGI_ERROR_DEVICE_(?:HUNG|REMOVED|RESET)/i.test(
    message,
  )
}

/**
 * A model loaded once and kept across jobs, dropped when its WebGPU device is
 * lost so the next job loads it again on a fresh device.
 *
 * A load that fails is not kept either: the next `get` tries again rather than
 * replaying the rejection.
 *
 * @param load - Builds the model. Called on first `get`, and again after a drop,
 *   with that call's arguments (a progress callback, say).
 * @param dispose - Frees a dropped model. Errors from it are ignored, since a
 *   model on a lost device may refuse to be disposed.
 *
 * @example
 * const cache = createModelCache(() => loadOcrModel(), (m) => m.model.dispose())
 * try {
 *   await run(await cache.get())
 * } catch (err) {
 *   if (cache.failed(err)) console.warn('device lost — reloading next time')
 *   throw err
 * }
 */
export function createModelCache<T, A extends unknown[] = []>(
  load: (...args: A) => Promise<T>,
  dispose: (model: T) => unknown,
): {
  /** The model, loading it if nothing is cached. `args` reach `load` only then. */
  get(...args: A): Promise<T>
  /** Drops the model if `err` is a lost device. True when it dropped one. */
  failed(err: unknown): boolean
  /** Drops and disposes the model, if one is cached. */
  drop(): void
} {
  let current: Promise<T> | null = null
  const drop = () => {
    const dropped = current
    current = null
    void dropped?.then((model) => dispose(model)).catch(() => {})
  }
  return {
    drop,
    get(...args) {
      if (current) return current
      const loading = load(...args)
      current = loading
      loading.catch(() => {
        if (current === loading) current = null
      })
      return loading
    },
    failed(err) {
      if (!current || !isDeviceLostError(err)) return false
      drop()
      return true
    },
  }
}

/** Queue depth, for status UI and diagnostics. */
export function aiQueueDepth(): { waiting: number; running: boolean } {
  return { waiting: waiting.length, running }
}
