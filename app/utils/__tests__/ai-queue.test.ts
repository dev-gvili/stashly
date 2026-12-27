import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  aiQueueDepth,
  createModelCache,
  enqueue,
  gpuModelEnded,
  isDeviceLostError,
  loadedGpuModels,
  type GpuModel,
} from '@/workers/ai-queue'
import { gpuBudgetMB } from '@/ai/capabilities'

/** A job that resolves only when told to, so ordering is deterministic. */
function gate() {
  let release!: () => void
  const promise = new Promise<void>((r) => (release = r))
  return { promise, release }
}

describe('ai-queue', () => {
  it('runs one job at a time', async () => {
    const g = gate()
    let secondStarted = false

    const first = enqueue(async () => {
      await g.promise
      return 'first'
    })
    const second = enqueue(async () => {
      secondStarted = true
      return 'second'
    })

    expect(secondStarted).toBe(false)
    g.release()
    await Promise.all([first, second])
    expect(secondStarted).toBe(true)
  })

  it('keeps FIFO order within one priority', async () => {
    const g = gate()
    const order: number[] = []
    const blocker = enqueue(() => g.promise)

    const jobs = [1, 2, 3].map((n) =>
      enqueue(async () => {
        order.push(n)
      })
    )

    g.release()
    await Promise.all([blocker, ...jobs])
    expect(order).toEqual([1, 2, 3])
  })

  it('lets an interactive job jump ahead of queued background work', async () => {
    // The real scenario: OCR pages queued, then the user searches. Without
    // priority the search waits for every page.
    const g = gate()
    const order: string[] = []
    const blocker = enqueue(() => g.promise)

    const bg1 = enqueue(async () => void order.push('ocr-page-1'), 'background')
    const bg2 = enqueue(async () => void order.push('ocr-page-2'), 'background')
    const query = enqueue(async () => void order.push('query'), 'interactive')

    g.release()
    await Promise.all([blocker, bg1, bg2, query])
    expect(order[0]).toBe('query')
  })

  it('does not preempt a job already running', async () => {
    const g = gate()
    const order: string[] = []

    const running = enqueue(async () => {
      await g.promise
      order.push('running-background')
    }, 'background')
    const query = enqueue(async () => void order.push('query'), 'interactive')

    g.release()
    await Promise.all([running, query])
    expect(order).toEqual(['running-background', 'query'])
  })

  it('frees the queue when a job throws', async () => {
    await expect(
      enqueue(async () => {
        throw new Error('boom')
      })
    ).rejects.toThrow('boom')

    // A leaked `running` flag here would deadlock every later job.
    await expect(enqueue(async () => 'after')).resolves.toBe('after')
    expect(aiQueueDepth()).toEqual({ waiting: 0, running: false })
  })

  it('reports queue depth', async () => {
    const g = gate()
    const blocker = enqueue(() => g.promise)
    const queued = enqueue(async () => 'x')

    expect(aiQueueDepth().waiting).toBe(1)
    g.release()
    await Promise.all([blocker, queued])
    expect(aiQueueDepth()).toEqual({ waiting: 0, running: false })
  })
})

describe('isDeviceLostError', () => {
  it('recognises the ways a lost WebGPU device is reported', () => {
    // Shortened from the ONNX Runtime error after a Windows GPU watchdog reset (31 Oct 2026).
    expect(
      isDeviceLostError(
        new Error(
          "failed to call OrtRun(). ERROR_CODE: 1, ERROR_MESSAGE: ... Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost.",
        ),
      ),
    ).toBe(true)
    expect(isDeviceLostError(new Error('Device was lost'))).toBe(true)
    expect(isDeviceLostError('GPU device-lost')).toBe(true)
    expect(isDeviceLostError(new Error('DXGI_ERROR_DEVICE_HUNG (0x887A0006)'))).toBe(true)
  })

  it('leaves other failures alone', () => {
    expect(isDeviceLostError(new Error('out of memory'))).toBe(false)
    expect(isDeviceLostError(new Error('Failed to fetch'))).toBe(false)
    expect(isDeviceLostError(undefined)).toBe(false)
  })
})

describe('createModelCache', () => {
  const deviceLost = new Error("Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost.")

  /** A cache whose loads return numbered models, with spies on load and dispose. */
  function counting() {
    let loads = 0
    const load = vi.fn(async () => ({ id: ++loads }))
    const dispose = vi.fn()
    return { cache: createModelCache(load, dispose), load, dispose }
  }

  it('loads once and shares the model, concurrent callers included', async () => {
    const { cache, load } = counting()
    const [a, b] = await Promise.all([cache.get(), cache.get()])
    const c = await cache.get()
    expect(load).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
    expect(c).toBe(a)
  })

  it('drops the model on a lost device, disposes it and reloads on next use', async () => {
    const { cache, load, dispose } = counting()
    const first = await cache.get()

    expect(cache.failed(deviceLost)).toBe(true)
    const second = await cache.get()

    expect(load).toHaveBeenCalledTimes(2)
    expect(second).not.toBe(first)
    expect(dispose).toHaveBeenCalledWith(first)
  })

  it('keeps the model for any other error', async () => {
    const { cache, load, dispose } = counting()
    const first = await cache.get()

    expect(cache.failed(new Error('shape mismatch'))).toBe(false)

    expect(await cache.get()).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
    expect(dispose).not.toHaveBeenCalled()
  })

  it('has nothing to drop before a load', () => {
    const { cache, dispose } = counting()
    expect(cache.failed(deviceLost)).toBe(false)
    expect(dispose).not.toHaveBeenCalled()
  })

  it('retries a load that failed instead of replaying the rejection', async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce('model')
    const cache = createModelCache(load, () => {})

    await expect(cache.get()).rejects.toThrow('Failed to fetch')
    await expect(cache.get()).resolves.toBe('model')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('survives a dispose that throws', async () => {
    const cache = createModelCache(
      async () => 'model',
      () => {
        throw new Error('already destroyed')
      },
    )
    await cache.get()
    expect(cache.failed(deviceLost)).toBe(true)
    // Let the dispose run; an unhandled rejection would fail the run.
    await new Promise((resolve) => setTimeout(resolve, 0))
    await expect(cache.get()).resolves.toBe('model')
  })
})

describe('the GPU memory budget', () => {
  const made: GpuModel[] = []

  /** A model client: `release` ends its worker, as the real ones do. */
  function model(id: string, vramMB: number, busy?: () => boolean) {
    const release = vi.fn(() => gpuModelEnded(m))
    const m: GpuModel = { id, vramMB, release, busy }
    made.push(m)
    return m
  }
  const use = (m: GpuModel) => enqueue(async () => {}, 'default', m)
  const loaded = () => loadedGpuModels().map((m) => m.id)

  afterEach(() => {
    for (const m of made.splice(0)) gpuModelEnded(m)
  })

  it('keeps models loaded side by side while they fit', async () => {
    const ocr = model('ocr', 1406)
    const embed = model('embed', 1328)
    for (const m of [ocr, embed, ocr, embed]) await use(m)
    expect(loaded()).toEqual(['ocr', 'embed'])
    expect(ocr.release).not.toHaveBeenCalled()
  })

  it('ends the least recently used model first, and only as many as needed', async () => {
    const a = model('a', 1000)
    const b = model('b', 1000)
    const c = model('c', 900)
    for (const m of [a, b, c, a]) await use(m)
    await use(model('d', 1000))
    expect(b.release).toHaveBeenCalledTimes(1)
    expect(loaded()).toEqual(['c', 'a', 'd'])
  })

  it('makes room before the job starts, not after', async () => {
    const a = model('a', 2000)
    await use(a)
    let loadedAtStart: string[] = []
    await enqueue(async () => void (loadedAtStart = loaded()), 'default', model('b', 2000))
    expect(loadedAtStart).toEqual(['b'])
  })

  it('never ends a model that is still working outside the queue', async () => {
    const reading = model('echo', 2000, () => true)
    const idle = model('idle', 500)
    await use(reading)
    await use(idle)
    await use(model('new', 1000))
    expect(reading.release).not.toHaveBeenCalled()
    expect(loaded()).toEqual(['echo', 'new'])
  })

  it('still runs a model bigger than the whole budget, alone', async () => {
    const a = model('a', 500)
    await use(a)
    await use(model('huge', gpuBudgetMB() + 1))
    expect(loaded()).toEqual(['huge'])
  })

  it('keeps more models loaded once a bigger card was chosen', async () => {
    vi.stubGlobal('localStorage', { getItem: () => '8' })
    const a = model('a', 2000)
    for (const m of [a, model('b', 2000), model('c', 2000)]) await use(m)
    expect(loaded()).toEqual(['a', 'b', 'c'])
    vi.unstubAllGlobals()
    await use(model('d', 1000))
    expect(loaded()).toEqual(['c', 'd'])
  })

  it('stops counting a model whose worker ended by itself', async () => {
    const a = model('a', 2000)
    await use(a)
    gpuModelEnded(a)
    await use(model('b', 2000))
    expect(a.release).not.toHaveBeenCalled()
    expect(loaded()).toEqual(['b'])
  })

  it('runs the job even when ending another model throws', async () => {
    const stuck = model('stuck', 2000)
    stuck.release = () => {
      throw new Error('already gone')
    }
    await use(stuck)
    await expect(use(model('b', 2000))).resolves.toBeUndefined()
    expect(loaded()).toEqual(['b'])
  })
})

describe('a stall from too little graphics memory', () => {
  const CARD = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)'
  const stored = new Map<string, string>()

  afterEach(() => {
    vi.unstubAllGlobals()
    stored.clear()
  })

  /** A fresh queue on a 8 GB card, with a clock the jobs move by hand. */
  async function queueOnCard() {
    vi.resetModules()
    const queue = await import('@/workers/ai-queue')
    const capabilities = await import('@/ai/capabilities')
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    })
    const gl = {
      getExtension: (name: string) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : null),
      getParameter: () => CARD,
    }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) })
    const adapter = { info: { vendor: 'nvidia' }, features: new Set(), limits: { maxBufferSize: 2 ** 31 } }
    vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => adapter } })
    await capabilities.detectAiDevice()
    let clock = 0
    vi.stubGlobal('performance', { now: () => clock })
    const model = (id: string, vramMB: number) => {
      const m: GpuModel = { id, vramMB, release: () => queue.gpuModelEnded(m) }
      return m
    }
    const run = (m: GpuModel, ms: number) => queue.enqueue(async () => void (clock += ms), 'default', m)
    const loaded = () => queue.loadedGpuModels().map((m) => m.id)
    return { ...capabilities, model, run, loaded }
  }

  it('lowers the budget to what ran well, and keeps to it from the next job on', async () => {
    const { model, run, loaded, learnedGpuBudgetMB, knownAiDevice } = await queueOnCard()
    const a = model('a', 2_000)
    const b = model('b', 1_500)
    const c = model('c', 1_500)
    // The 20 s first runs are loading, and aren't judged.
    await run(a, 20_000)
    for (const ms of [400, 900, 500, 600]) await run(a, ms)
    await run(b, 20_000)
    await run(a, 700)
    await run(c, 20_000)
    await run(a, 10_300)
    expect(learnedGpuBudgetMB(knownAiDevice())).toBe(3_500)
    await run(a, 500)
    expect(loaded()).toEqual(['c', 'a'])
  })

  it('does nothing when the same models ran well together before', async () => {
    const { model, run, learnedGpuBudgetMB, knownAiDevice } = await queueOnCard()
    const a = model('a', 2_000)
    await run(a, 0)
    await run(model('b', 2_000), 0)
    for (const ms of [500, 500, 500, 500, 10_300]) await run(a, ms)
    expect(learnedGpuBudgetMB(knownAiDevice())).toBeNull()
  })

  it('does nothing within the 4 GB default, or on a size chosen in Settings', async () => {
    const { model, run, learnedGpuBudgetMB, knownAiDevice } = await queueOnCard()
    const a = model('a', 2_000)
    await run(a, 0)
    for (const ms of [500, 500, 500, 10_300]) await run(a, ms)
    expect(learnedGpuBudgetMB(knownAiDevice())).toBeNull()
    stored.set('stashly:gpu-memory-gb', '8')
    await run(model('b', 2_000), 0)
    await run(a, 10_300)
    expect(learnedGpuBudgetMB(knownAiDevice())).toBeNull()
  })
})

describe('a lost WebGPU device', () => {
  // Each test loads fresh copies: the loss count and the tab's lost flag are per page load.
  async function freshQueue() {
    vi.resetModules()
    const queue = await import('@/workers/ai-queue')
    const capabilities = await import('@/ai/capabilities')
    const model = (id: string) => {
      const m: GpuModel = { id, vramMB: 500, release: vi.fn(() => queue.gpuModelEnded(m)) }
      return m
    }
    return { ...queue, ...capabilities, model }
  }
  const LOST = "Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost."

  it('runs the job once more on a fresh device, after ending every loaded model', async () => {
    const { enqueue, loadedGpuModels, model, isGpuLost } = await freshQueue()
    const embed = model('embed')
    const ocr = model('ocr')
    await enqueue(async () => {}, 'default', embed)
    let tries = 0
    const page = await enqueue(
      async () => {
        if (++tries === 1) throw new Error(LOST)
        return 'page text'
      },
      'background',
      ocr
    )
    expect(page).toBe('page text')
    expect(tries).toBe(2)
    // The reset killed the embedding model too: it is ended, not left to fail its next job.
    expect(embed.release).toHaveBeenCalledTimes(1)
    expect(loadedGpuModels().map((m) => m.id)).toEqual(['ocr'])
    expect(isGpuLost()).toBe(false)
  })

  it('turns WebGPU off for the tab on a second loss, and refuses GPU jobs from then on', async () => {
    const { enqueue, model, isGpuLost, detectAiDevice } = await freshQueue()
    // An adapter shaped like the browser's, so the before/after difference is the loss.
    const adapter = { info: { vendor: 'nvidia' }, features: new Set(['shader-f16']), limits: { maxBufferSize: 2 ** 31 } }
    vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => adapter } })
    expect(await detectAiDevice()).toMatchObject({ webgpu: true, shaderF16: true })
    const ocr = model('ocr')
    let tries = 0
    const failing = enqueue(
      async () => {
        tries++
        throw new Error(LOST)
      },
      'background',
      ocr
    )
    await expect(failing).rejects.toThrow('is lost')
    expect(tries).toBe(2)
    expect(isGpuLost()).toBe(true)
    expect(await detectAiDevice()).toMatchObject({ webgpu: false, shaderF16: false, gpuName: 'nvidia' })
    vi.unstubAllGlobals()

    const neverRuns = vi.fn(async () => 'vector')
    const refused = enqueue(neverRuns, 'interactive', model('embed'))
    await expect(refused).rejects.toSatisfy((e: unknown) => isDeviceLostError(e))
    expect(neverRuns).not.toHaveBeenCalled()
    // CPU work still runs.
    await expect(enqueue(async () => 'cpu')).resolves.toBe('cpu')
  })

  it('counts losses across jobs: a later loss in the same tab is not retried', async () => {
    const { enqueue, model, isGpuLost } = await freshQueue()
    let first = 0
    await enqueue(
      async () => {
        if (++first === 1) throw new Error(LOST)
      },
      'default',
      model('caption')
    )
    let second = 0
    await expect(
      enqueue(
        async () => {
          second++
          throw new Error('DXGI_ERROR_DEVICE_HUNG')
        },
        'default',
        model('depth')
      )
    ).rejects.toThrow('DEVICE_HUNG')
    expect(second).toBe(1)
    expect(isGpuLost()).toBe(true)
  })

  it('does not retry another error, or a job that names no GPU model', async () => {
    const { enqueue, model, isGpuLost } = await freshQueue()
    const other = vi.fn(async () => {
      throw new Error('out of memory')
    })
    await expect(enqueue(other, 'default', model('a'))).rejects.toThrow('out of memory')
    expect(other).toHaveBeenCalledTimes(1)
    const cpu = vi.fn(async () => {
      throw new Error(LOST)
    })
    await expect(enqueue(cpu)).rejects.toThrow('is lost')
    expect(cpu).toHaveBeenCalledTimes(1)
    expect(isGpuLost()).toBe(false)
  })
})
