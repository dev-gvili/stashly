/**
 * `paddle-ocr.ai.ts` must replace its worker after any failure: after a GPU
 * reset, ONNX Runtime inside the old worker never works again, so reusing it
 * failed every later page and document until a reload (31 Oct 2026).
 *
 * Vitest runs in Node with no `Worker`; this fake speaks the worker's real
 * protocol, so the client is exercised up to the `postMessage` boundary.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PaddleRequest, PaddleResponse } from '../paddle-ocr.worker'

const record = {
  started: 0,
  terminated: 0,
  requests: [] as PaddleRequest['type'][],
  backends: [] as PaddleRequest['backend'][],
  current: null as FakePaddleWorker | null,
  /** While set, a CPU page replies only once this resolves. */
  cpuHold: null as Promise<void> | null,
  cpuWaiting: 0,
  /**
   * While set, every WebGPU request of every worker answers with this error.
   * The queue retries a lost device once on a fresh worker (13 Dec 2026), so a
   * second loss needs the fresh worker to fail too; the CPU path is not hit.
   */
  failWebgpu: null as string | null,
}

class FakePaddleWorker {
  onmessage: ((event: MessageEvent<PaddleResponse>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  failNext: string | null = null
  crashOnNext: string | null = null
  private loaded = false

  constructor() {
    record.started++
    record.current = this
  }

  postMessage(request: PaddleRequest) {
    queueMicrotask(async () => {
      if (request.backend === 'wasm' && record.cpuHold) {
        record.cpuWaiting++
        await record.cpuHold
      }
      if (this.crashOnNext) {
        const message = this.crashOnNext
        this.crashOnNext = null
        this.onerror?.({ message } as ErrorEvent)
        return
      }
      const failure =
        this.failNext ?? (request.backend === 'webgpu' ? record.failWebgpu : null)
      if (failure) {
        this.failNext = null
        this.reply({ id: request.id, type: 'error', message: failure })
        return
      }
      record.requests.push(request.type)
      record.backends.push(request.backend)
      const loadMs = this.loaded ? undefined : 5
      this.loaded = true
      if (request.type === 'load') {
        this.reply({ id: request.id, type: 'loaded', loadMs })
        return
      }
      this.reply({
        id: request.id,
        type: 'page',
        page: {
          text: 'Quarterly storage audit',
          confidence: 0.99,
          lines: 1,
          readLines: [{ text: 'Quarterly storage audit', confidence: 0.99 }],
          boxes: [],
        },
        timing: { detMs: 1, recMs: 2, decodeMs: 3, outMB: 4, pixels: 1000 },
        loadMs,
      })
    })
  }

  terminate() {
    record.terminated++
    if (record.current === this) record.current = null
  }

  private reply(data: PaddleResponse) {
    this.onmessage?.({ data } as MessageEvent<PaddleResponse>)
  }
}

vi.stubGlobal('Worker', FakePaddleWorker)
const stubGpu = (adapter: object | null) =>
  vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => adapter } })

type Client = typeof import('../paddle-ocr.ai')
let paddleOcrPage: Client['paddleOcrPage']
let preloadPaddleOcr: Client['preloadPaddleOcr']
let idleMs: number
let enqueue: typeof import('../ai-queue').enqueue

const page = (pageNum: number) => ({ blob: new Blob(['png']), pageNum })

// A fresh client each time: a lost GPU is remembered for the life of the tab.
beforeEach(async () => {
  vi.resetModules()
  stubGpu({ features: new Set(), limits: {} })
  ;({ paddleOcrPage, preloadPaddleOcr, PADDLE_IDLE_RELEASE_MS: idleMs } = await import('../paddle-ocr.ai'))
  ;({ enqueue } = await import('../ai-queue'))
  record.cpuHold = null
  record.cpuWaiting = 0
  record.failWebgpu = null
  record.requests.length = 0
  record.backends.length = 0
})

describe('paddleOcrPage', () => {
  it("returns the worker's page and keeps one worker across pages", async () => {
    const before = record.started
    await preloadPaddleOcr()
    const first = await paddleOcrPage(page(1))
    await paddleOcrPage(page(2))

    expect(first).toEqual({
      text: 'Quarterly storage audit',
      confidence: 0.99,
      lines: 1,
      readLines: [{ text: 'Quarterly storage audit', confidence: 0.99 }],
      boxes: [],
      backend: 'webgpu',
    })
    expect(record.requests).toEqual(['load', 'read', 'read'])
    expect(record.started - before).toBeLessThanOrEqual(1)
  })

  it('reads the page again on a fresh GPU worker after one lost device, and stays on the GPU', async () => {
    await paddleOcrPage(page(1))
    const { started, terminated } = record
    record.current!.failNext = "Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost."

    expect((await paddleOcrPage(page(2))).backend).toBe('webgpu')
    await paddleOcrPage(page(3))
    expect(record.backends).toEqual(['webgpu', 'webgpu', 'webgpu'])
    expect(record.terminated).toBe(terminated + 1)
    expect(record.started).toBe(started + 1)
  })

  it('reads the page again on the CPU when the fresh worker loses its device too, and stays there', async () => {
    await paddleOcrPage(page(1))
    const { started, terminated } = record
    record.failWebgpu = "Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost."

    expect((await paddleOcrPage(page(2))).text).toBe('Quarterly storage audit')
    await paddleOcrPage(page(3))
    expect(record.backends).toEqual(['webgpu', 'wasm', 'wasm'])
    // The lost worker, the fresh GPU worker that lost its device, and the CPU
    // worker started for page 2 (which page 3 reuses).
    expect(record.started).toBe(started + 2)
    expect(record.terminated).toBe(terminated + 2)
  })

  it('reads on the CPU, and says so, in a browser without a GPU adapter', async () => {
    stubGpu(null)
    expect((await paddleOcrPage(page(1))).backend).toBe('wasm')
    expect(record.backends).toEqual(['wasm'])
  })

  it('leaves the GPU queue free while a page is read on the CPU', async () => {
    await paddleOcrPage(page(1))
    record.failWebgpu = '[Device] is lost.'
    let finish!: () => void
    record.cpuHold = new Promise((resolve) => (finish = resolve))
    const read: number[] = []
    const pages = [2, 3].map((n) => paddleOcrPage(page(n)).then(() => read.push(n)))

    await vi.waitFor(() => expect(record.cpuWaiting).toBe(1))

    // A search embedded meanwhile: a CPU page took 39 to 42 s (8 Dec 2026).
    const search = enqueue(async () => 'embedded', 'interactive')
    const first = await Promise.race([search, new Promise((resolve) => setTimeout(resolve, 200, 'blocked'))])
    expect(first).toBe('embedded')
    expect(read).toEqual([])

    finish()
    await Promise.all(pages)
    expect(read).toEqual([2, 3])
    expect(record.backends).toEqual(['webgpu', 'wasm', 'wasm'])
  })

  it('does not end the worker under a CPU page that outlasts the idle time', async () => {
    vi.useFakeTimers()
    try {
      await paddleOcrPage(page(1))
      record.failWebgpu = '[Device] is lost.'
      await paddleOcrPage(page(2))
      const { terminated } = record
      let finish!: () => void
      record.cpuHold = new Promise((resolve) => (finish = resolve))
      const slow = paddleOcrPage(page(3))
      await vi.advanceTimersByTimeAsync(idleMs + 10)
      expect(record.terminated).toBe(terminated)
      finish()
      expect((await slow).lines).toBe(1)
      await vi.advanceTimersByTimeAsync(idleMs + 10)
      expect(record.terminated).toBe(terminated + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends the worker a minute after the last page', async () => {
    vi.useFakeTimers()
    try {
      await paddleOcrPage(page(1))
      const { terminated } = record
      await vi.advanceTimersByTimeAsync(idleMs - 1000)
      await paddleOcrPage(page(2))
      await vi.advanceTimersByTimeAsync(idleMs - 1000)
      expect(record.terminated).toBe(terminated)
      await vi.advanceTimersByTimeAsync(1010)
      expect(record.terminated).toBe(terminated + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('replaces the worker after any error, not only a lost device', async () => {
    await paddleOcrPage(page(1))
    const started = record.started
    // What ONNX Runtime threw on the page after a GPU reset: a bare number.
    record.current!.failNext = '30297848'

    await expect(preloadPaddleOcr()).rejects.toThrow('30297848')
    await preloadPaddleOcr()
    expect(record.started).toBe(started + 1)
  })

  it('fails the waiting page when the worker crashes, then recovers', async () => {
    await paddleOcrPage(page(1))
    const started = record.started
    record.current!.crashOnNext = 'out of memory'

    await expect(paddleOcrPage(page(2))).rejects.toThrow('PaddleOCR worker failed: out of memory')
    expect((await paddleOcrPage(page(3))).lines).toBe(1)
    expect(record.started).toBe(started + 1)
  })
})
