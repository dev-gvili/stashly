/**
 * `embedding.worker.ts` itself, with transformers.js mocked and `self` stubbed
 * (Vitest runs in Node, with no `Worker`). The client side is covered by
 * `embedding-batches.test.ts` against a fake worker; this covers the worker's
 * model cache: a failed load or a lost device must not stick.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMBEDDING } from '@/ai/embedding-model'
import type { EmbeddingRequest, EmbeddingResponse } from '../embedding.worker'

const loadModel = vi.fn()
const loadTokenizer = vi.fn()
vi.mock('@huggingface/transformers', () => ({
  env: {},
  AutoModel: { from_pretrained: loadModel },
  AutoTokenizer: { from_pretrained: loadTokenizer },
  // The stub model already behaves like a pipeline: calling it embeds.
  FeatureExtractionPipeline: function ({ model }: { model: unknown }) {
    return model
  },
}))

// The files themselves are covered by `model-cache.test.ts`. This stand-in
// reports one download step, as a first load would.
vi.mock('@/ai/model-cache', () => ({
  withVerifiedFiles: async (
    _env: unknown,
    _files: unknown,
    report: ((progress: object) => void) | undefined,
    load: () => Promise<unknown>
  ) => {
    report?.({ loaded: 1, total: 2 })
    return load()
  },
}))

type Self = {
  postMessage: (m: EmbeddingResponse) => void
  onmessage: ((e: { data: EmbeddingRequest }) => Promise<void>) | null
}

let posted: EmbeddingResponse[]
let worker: Self

/** A pipeline stub: one 2-dim vector per text, or `fail` thrown when run. */
function extractor(fail?: Error) {
  const run = vi.fn(async (texts: string[]) => {
    if (fail) throw fail
    return {
      dims: [texts.length, 2],
      data: Float32Array.from(texts.flatMap(() => [1, 0])),
    }
  })
  return Object.assign(run, { dispose: vi.fn() })
}

async function send(request: EmbeddingRequest): Promise<EmbeddingResponse> {
  await worker.onmessage!({ data: request })
  return posted.at(-1)!
}

beforeEach(async () => {
  vi.resetModules()
  loadModel.mockReset()
  loadTokenizer.mockReset()
  loadTokenizer.mockResolvedValue({})
  posted = []
  worker = { postMessage: (m) => posted.push(m), onmessage: null }
  vi.stubGlobal('self', worker)
  await import('../embedding.worker')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('embedding.worker', () => {
  it('loads the model once for every request', async () => {
    loadModel.mockResolvedValue(extractor())
    expect(await send({ id: 1, texts: ['a'] })).toMatchObject({
      type: 'result',
    })
    expect(await send({ id: 2, texts: ['b'] })).toMatchObject({
      type: 'result',
    })
    expect(loadModel).toHaveBeenCalledTimes(1)
  })

  it('asks for every file at the pinned commit, never main', async () => {
    loadModel.mockResolvedValue(extractor())
    await send({ id: 1, texts: ['a'] })
    for (const load of [loadModel, loadTokenizer]) {
      expect(load).toHaveBeenCalledWith(
        EMBEDDING.repo,
        expect.objectContaining({ revision: EMBEDDING.revision })
      )
    }
  })

  it('retries a model load that failed instead of replaying the rejection', async () => {
    loadModel
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce(extractor())
    expect(await send({ id: 1, texts: ['a'] })).toEqual({
      type: 'error',
      id: 1,
      message: 'Failed to fetch',
    })
    expect(await send({ id: 2, texts: ['a'] })).toEqual({
      type: 'result',
      id: 2,
      vectors: [[1, 0]],
    })
    expect(loadModel).toHaveBeenCalledTimes(2)
  })

  it('drops and disposes the model on a lost device, and reloads it next time', async () => {
    const dead = extractor(new Error('[Device] is lost'))
    loadModel.mockResolvedValueOnce(dead).mockResolvedValueOnce(extractor())
    expect(await send({ id: 1, texts: ['a'] })).toMatchObject({ type: 'error' })
    expect(await send({ id: 2, texts: ['a'] })).toMatchObject({
      type: 'result',
    })
    expect(loadModel).toHaveBeenCalledTimes(2)
    expect(dead.dispose).toHaveBeenCalledTimes(1)
  })

  it('keeps the model after any other inference error', async () => {
    loadModel.mockResolvedValue(extractor(new Error('shape mismatch')))
    await send({ id: 1, texts: ['a'] })
    await send({ id: 2, texts: ['a'] })
    expect(loadModel).toHaveBeenCalledTimes(1)
  })

  it('reports download progress only to a request that asked for it', async () => {
    loadModel.mockResolvedValue(extractor())
    await send({ id: 1, texts: ['a'] })
    expect(posted.map((m) => m.type)).toEqual(['result'])
  })

  it('reports a retried load’s progress against the request that retried it', async () => {
    loadModel
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce(extractor())
    await send({ id: 1, texts: ['a'] })
    posted = []
    await send({ id: 2, texts: ['a'], wantsProgress: true })
    expect(posted).toEqual([
      { type: 'progress', id: 2, progress: { status: 'progress', loaded: 1, total: 2 } },
      { type: 'result', id: 2, vectors: [[1, 0]] },
    ])
  })
})
