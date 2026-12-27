/**
 * The caption worker's main-thread client when the worker goes silent. The
 * worker is a fake that never answers by itself, so no GPU is needed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CaptionRequest, CaptionResponse } from '../caption.worker'

class FakeCaptionWorker {
  static all: FakeCaptionWorker[] = []
  onmessage: ((event: { data: CaptionResponse }) => void) | null = null
  requests: CaptionRequest[] = []
  terminated = false
  constructor() {
    FakeCaptionWorker.all.push(this)
  }
  postMessage(request: CaptionRequest) {
    this.requests.push(request)
  }
  terminate() {
    this.terminated = true
  }
  reply(message: { type: 'progress' } | { type: 'result'; text: string }) {
    const { id } = this.requests.at(-1)!
    const timing = { decodeMs: 1, prepareMs: 1, generateMs: 1, outputTokens: 1 }
    this.onmessage!({
      data: message.type === 'result' ? { ...message, id, timing } : { ...message, id, progress: {} },
    })
  }
}

vi.mock('@/ai/capabilities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/ai/capabilities')>()),
  detectAiDevice: async () => ({ webgpu: true, shaderF16: true }),
}))

const image = new Blob(['x'], { type: 'image/jpeg' })
const text = 'A mountain at dusk under a pink sky.'

describe('caption worker client', () => {
  let client: typeof import('../caption.ai')

  beforeEach(async () => {
    FakeCaptionWorker.all = []
    vi.stubGlobal('Worker', FakeCaptionWorker)
    vi.resetModules()
    client = await import('../caption.ai')
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('ends a worker that goes silent, and captions the next image on a fresh one', async () => {
    const first = expect(client.captionImage(image)).rejects.toThrow('stopped answering')
    const second = client.captionImage(image)
    await vi.advanceTimersByTimeAsync(client.CAPTION_SILENCE_MS)
    await first
    expect(FakeCaptionWorker.all[0].terminated).toBe(true)

    FakeCaptionWorker.all[1].reply({ type: 'result', text })
    expect(await second).toMatchObject({ status: 'captioned', caption: text })
  })

  it('leaves a slow download alone while it makes progress', async () => {
    const captioned = client.captionImage(image)
    await vi.advanceTimersByTimeAsync(client.CAPTION_SILENCE_MS - 1)
    const [worker] = FakeCaptionWorker.all
    worker.reply({ type: 'progress' })
    await vi.advanceTimersByTimeAsync(client.CAPTION_SILENCE_MS - 1)
    expect(worker.terminated).toBe(false)

    worker.reply({ type: 'result', text })
    expect(await captioned).toMatchObject({ status: 'captioned' })
  })
})
