import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DOWNLOAD_STALL_MS,
  downloadFiles,
  evictModel,
  keepModelsStored,
  loadModelFile,
  MODEL_CACHE,
  missingBytes,
  storedBytes,
  trackDownload,
  withVerifiedFiles,
} from '../model-cache'
import { modelUrl, type AiModel, type AiModelSpec } from '../models'

const COMMIT = '0123456789abcdef0123456789abcdef01234567'
const OLD_COMMIT = 'f'.repeat(40)

/** A declared file holding `content`. */
function file(content: string, overrides: Partial<AiModelSpec> = {}): AiModelSpec {
  return {
    repo: 'a/model',
    revision: COMMIT,
    file: 'onnx/model.onnx',
    bytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex'),
    backend: 'webgpu',
    dtype: 'fp32',
    ...overrides,
  }
}

/** Cache Storage in memory: bucket name → URL → body. `full` refuses every write. */
function fakeCaches(initial: Record<string, Record<string, string>> = {}, { full = false } = {}) {
  const buckets = new Map(Object.entries(initial).map(([name, files]) => [name, new Map(Object.entries(files))]))
  const open = async (name: string) => {
    if (!buckets.has(name)) buckets.set(name, new Map())
    const store = buckets.get(name)!
    return {
      keys: async () => [...store.keys()].map((url) => ({ url })),
      match: async (url: string) =>
        store.has(url)
          ? new Response(store.get(url), { headers: { 'content-length': String(store.get(url)!.length) } })
          : undefined,
      put: async (url: string, response: Response) => {
        if (full) throw new DOMException('full', 'QuotaExceededError')
        store.set(url, await response.text())
      },
      delete: async (url: string) => store.delete(url),
    }
  }
  vi.stubGlobal('caches', {
    open,
    has: async (name: string) => buckets.has(name),
    delete: async (name: string) => buckets.delete(name),
  })
  return {
    files: (name: string) => Object.fromEntries(buckets.get(name) ?? []),
    has: (name: string) => buckets.has(name),
  }
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
let fetched: string[]

/** Answers every download with `content`. */
function serve(content: string, status = 200) {
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    return new Response(content, { status })
  })
}

beforeEach(() => {
  fetched = []
  serve('unexpected download')
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loadModelFile', () => {
  it('downloads once, then reads the stored copy', async () => {
    const { files } = fakeCaches()
    const spec = file('weights')
    serve('weights')
    expect(text(await loadModelFile(spec))).toBe('weights')
    expect(text(await loadModelFile(spec))).toBe('weights')
    expect(fetched).toEqual([modelUrl(spec)])
    expect(files(MODEL_CACHE)).toEqual({ [modelUrl(spec)]: 'weights' })
  })

  it('refuses a file whose SHA-256 differs, and stores nothing', async () => {
    const { files } = fakeCaches()
    serve('WEIGHTS')
    await expect(loadModelFile(file('weights'))).rejects.toThrow(/SHA-256/)
    expect(files(MODEL_CACHE)).toEqual({})
  })

  it.each(['weight', 'weights and more'])('refuses a download of the wrong size (%j)', async (body) => {
    const { files } = fakeCaches()
    serve(body)
    await expect(loadModelFile(file('weights'))).rejects.toThrow(/bytes/)
    expect(files(MODEL_CACHE)).toEqual({})
  })

  it('says which file failed to download', async () => {
    fakeCaches()
    serve('gone', 404)
    await expect(loadModelFile(file('weights'))).rejects.toThrow(/onnx\/model\.onnx answered 404/)
  })

  describe('a download that goes silent', () => {
    /** The first `stalls` answers send part of the file and then nothing, as a dropped Wi-Fi does. */
    function serveStalled(content: string, stalls: number) {
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        fetched.push(url)
        if (fetched.length > stalls) return new Response(content)
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(content.slice(0, 2)))
              init?.signal?.addEventListener('abort', () => controller.error(init.signal!.reason))
            },
          })
        )
      })
    }

    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('starts over once and gets the file', async () => {
      const spec = file('weights')
      fakeCaches()
      serveStalled('weights', 1)
      const loading = loadModelFile(spec)
      await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS + 1_000)
      expect(text(await loading)).toBe('weights')
      expect(fetched).toHaveLength(2)
    })

    it('fails, rather than waiting forever, when it stalls again', async () => {
      fakeCaches()
      serveStalled('weights', 2)
      const loading = expect(loadModelFile(file('weights'))).rejects.toThrow('stopped downloading')
      await vi.advanceTimersByTimeAsync(2 * DOWNLOAD_STALL_MS + 1_000)
      await loading
      expect(fetched).toHaveLength(2)
    })
  })

  it('downloads a damaged stored copy again', async () => {
    const spec = file('weights')
    const { files } = fakeCaches({ [MODEL_CACHE]: { [modelUrl(spec)]: 'wei' } })
    serve('weights')
    expect(text(await loadModelFile(spec))).toBe('weights')
    expect(files(MODEL_CACHE)).toEqual({ [modelUrl(spec)]: 'weights' })
  })

  it('still returns the file when storage is full or missing', async () => {
    const spec = file('weights')
    serve('weights')
    fakeCaches({}, { full: true })
    expect(text(await loadModelFile(spec))).toBe('weights')
    vi.stubGlobal('caches', undefined)
    expect(text(await loadModelFile(spec))).toBe('weights')
  })

  it('drops the same repo’s older revisions, and only those', async () => {
    const spec = file('weights')
    const other = modelUrl(file('x', { repo: 'a/model-2', revision: OLD_COMMIT }))
    const { files } = fakeCaches({
      [MODEL_CACHE]: { [modelUrl({ ...spec, revision: OLD_COMMIT })]: 'old', [other]: 'x' },
    })
    serve('weights')
    await loadModelFile(spec)
    expect(files(MODEL_CACHE)).toEqual({ [other]: 'x', [modelUrl(spec)]: 'weights' })
  })
})

describe('files stored before the shared cache', () => {
  it('moves a matching file instead of downloading it, and drops the emptied bucket', async () => {
    const spec = file('weights')
    const { files, has } = fakeCaches({ 'stashly-echo-v1': { [modelUrl(spec)]: 'weights' } })
    expect(text(await loadModelFile(spec))).toBe('weights')
    expect(fetched).toEqual([])
    expect(files(MODEL_CACHE)).toEqual({ [modelUrl(spec)]: 'weights' })
    expect(has('stashly-echo-v1')).toBe(false)
  })

  it('takes transformers.js’s copy from main when the content is the pinned one', async () => {
    const spec = file('weights')
    const wasm = 'https://cdn.jsdelivr.net/ort.wasm'
    const { files } = fakeCaches({
      'transformers-cache': { [modelUrl({ ...spec, revision: 'main' })]: 'weights', [wasm]: 'wasm' },
    })
    await loadModelFile(spec)
    expect(fetched).toEqual([])
    expect(files('transformers-cache')).toEqual({ [wasm]: 'wasm' })
  })

  it('replaces a copy that does not match', async () => {
    const spec = file('weights')
    const { files } = fakeCaches({ 'transformers-cache': { [modelUrl({ ...spec, revision: 'main' })]: 'WEIGHTS' } })
    serve('weights')
    expect(text(await loadModelFile(spec))).toBe('weights')
    expect(files('transformers-cache')).toEqual({})
  })

  it('keeps the old copy when the new one cannot be stored', async () => {
    const spec = file('weights')
    const { files } = fakeCaches({ 'stashly-echo-v1': { [modelUrl(spec)]: 'weights' } }, { full: true })
    expect(text(await loadModelFile(spec))).toBe('weights')
    expect(files('stashly-echo-v1')).toEqual({ [modelUrl(spec)]: 'weights' })
  })
})

describe('trackDownload', () => {
  const a = file('aaaa', { file: 'a' })
  const b = file('bbbbbb', { file: 'b' })

  it('counts only the files still to download, across all of them', async () => {
    fakeCaches({ [MODEL_CACHE]: { [modelUrl(a)]: 'aaaa' } })
    const report = vi.fn()
    const onChunk = await trackDownload([a, b], report)
    await loadModelFile(a, onChunk)
    serve('bbbbbb')
    await loadModelFile(b, onChunk)
    expect(report).toHaveBeenLastCalledWith({ loaded: 6, total: 6 })
  })

  it('reports nothing when everything is stored', async () => {
    fakeCaches({ [MODEL_CACHE]: { [modelUrl(a)]: 'aaaa' } })
    const report = vi.fn()
    await loadModelFile(a, await trackDownload([a], report))
    expect(report).not.toHaveBeenCalled()
  })
})

describe('withVerifiedFiles', () => {
  type Env = Parameters<typeof withVerifiedFiles>[0]
  const newEnv = (): Env => ({ useCustomCache: false, customCache: null, fetch: (url) => fetch(url) })
  const read = async (env: Env, url: string) => {
    const hit = await env.customCache!.match(url)
    return hit instanceof Response ? hit.text() : hit
  }

  it('has every file ready before transformers.js loads', async () => {
    fakeCaches()
    const spec = file('weights')
    serve('weights')
    const env = newEnv()
    expect(await withVerifiedFiles(env, [spec], undefined, () => read(env, modelUrl(spec)))).toBe('weights')
    expect(env.useCustomCache).toBe(true)
  })

  it('never starts the load when a file fails its check', async () => {
    fakeCaches()
    serve('WEIGHTS')
    const load = vi.fn()
    const env = newEnv()
    await expect(withVerifiedFiles(env, [file('weights')], undefined, load)).rejects.toThrow(/SHA-256/)
    expect(load).not.toHaveBeenCalled()
  })

  it('lets the library download nothing of a verified model itself', async () => {
    fakeCaches()
    const spec = file('weights')
    serve('weights')
    const env = newEnv()
    await withVerifiedFiles(env, [spec], undefined, async () => {})
    await withVerifiedFiles(env, [spec], undefined, async () => {})
    fetched = []
    expect((await env.fetch(modelUrl({ ...spec, file: 'undeclared.json' }))).status).toBe(404)
    expect(fetched).toEqual([])
    // Other repos (the AI Studio demo's) and the library's WASM still download.
    const others = [modelUrl({ ...spec, repo: 'a/model-2' }), 'https://cdn.jsdelivr.net/ort.wasm']
    for (const url of others) expect((await env.fetch(url)).status).toBe(200)
    expect(fetched).toEqual(others)
  })

  it('hands over the bytes when nothing can be stored, then lets them go', async () => {
    fakeCaches({}, { full: true })
    const spec = file('weights')
    serve('weights')
    const env = newEnv()
    expect(await withVerifiedFiles(env, [spec], undefined, () => read(env, modelUrl(spec)))).toBe('weights')
    expect(await read(env, modelUrl(spec))).toBeUndefined()
  })

  it('leaves the library’s own files (its WASM) in its own bucket', async () => {
    const { files } = fakeCaches()
    const env = newEnv()
    await withVerifiedFiles(env, [], undefined, async () => {
      await env.customCache!.put('https://cdn.jsdelivr.net/ort.wasm', new Response('wasm'))
      expect(await read(env, 'https://cdn.jsdelivr.net/ort.wasm')).toBe('wasm')
    })
    expect(files('transformers-cache')).toEqual({ 'https://cdn.jsdelivr.net/ort.wasm': 'wasm' })
  })
})

describe('storedBytes, downloadFiles and evictModel', () => {
  const gpu = file('gpu weights', { file: 'gpu' })
  const cpu = file('cpu', { file: 'cpu', backend: 'wasm' })
  const shared = file('words', { file: 'vocab', dtype: null })
  const model: AiModel = { id: 'm', name: 'M', use: 'Tests', vramMB: 100, variants: [[gpu, shared], [cpu, { ...shared, backend: 'wasm' }]] }

  it('counts each stored file once, old buckets included', async () => {
    fakeCaches({
      [MODEL_CACHE]: { [modelUrl(gpu)]: 'gpu weights' },
      'stashly-echo-v1': { [modelUrl(shared)]: 'words' },
    })
    expect(await storedBytes(model)).toBe(gpu.bytes + shared.bytes)
    expect(await missingBytes(model.variants[1]!)).toBe(cpu.bytes)
  })

  it('downloads only the files that are missing, and reports those', async () => {
    const { files } = fakeCaches({ [MODEL_CACHE]: { [modelUrl(shared)]: 'words' } })
    serve('gpu weights')
    const report = vi.fn()
    await downloadFiles([gpu, shared], report)
    expect(fetched).toEqual([modelUrl(gpu)])
    expect(report).toHaveBeenLastCalledWith({ loaded: gpu.bytes, total: gpu.bytes })
    expect(files(MODEL_CACHE)[modelUrl(gpu)]).toBe('gpu weights')
  })

  it('fails a download the browser has no room for', async () => {
    fakeCaches({}, { full: true })
    serve('gpu weights')
    await expect(downloadFiles([gpu])).rejects.toThrow(/could not store/)
  })

  it('evicts a model everywhere and nothing else', async () => {
    const other = modelUrl(file('x', { repo: 'b/other' }))
    const { files } = fakeCaches({
      [MODEL_CACHE]: { [modelUrl(gpu)]: 'gpu weights', [other]: 'x' },
      'stashly-echo-v1': { [modelUrl(shared)]: 'words' },
    })
    await evictModel(model)
    expect(await storedBytes(model)).toBe(0)
    expect(files(MODEL_CACHE)).toEqual({ [other]: 'x' })
  })
})

describe('keepModelsStored', () => {
  const storage = (persisted: boolean) => ({ persisted: vi.fn(async () => persisted), persist: vi.fn(async () => true) })

  it('asks the browser only when storage is not persistent yet', async () => {
    const already = storage(true)
    vi.stubGlobal('navigator', { storage: already })
    expect(await keepModelsStored()).toBe(true)
    expect(already.persist).not.toHaveBeenCalled()
    const not = storage(false)
    vi.stubGlobal('navigator', { storage: not })
    expect(await keepModelsStored()).toBe(true)
    expect(not.persist).toHaveBeenCalledTimes(1)
  })

  it('is false, not an error, where the browser has no such API', async () => {
    vi.stubGlobal('navigator', {})
    expect(await keepModelsStored()).toBe(false)
  })
})
