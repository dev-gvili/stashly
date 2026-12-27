/**
 * Where every model file lives in the browser: one Cache Storage bucket, keyed
 * by the file's pinned URL. A file enters it only after its size and SHA-256
 * match its declaration, so a stored file needs no second hash when it's read.
 *
 * Why not the HTTP cache: Hugging Face's `resolve` URLs redirect to short-lived
 * signed ones, so it rarely keeps them.
 *
 * Works in workers and on the page. Without Cache Storage (blocked, full, an
 * insecure context) a model still runs; it downloads each time.
 */
import type { env as TransformersEnv } from '@huggingface/transformers'
import { modelUrl, type AiModel, type AiModelSpec } from './models'
import { retryAsync } from './retry'

export const MODEL_CACHE = 'stashly-models-v1'

/** transformers.js's own bucket. It keeps the library's WASM files there. */
const TRANSFORMERS_CACHE = 'transformers-cache'

/** Each worker's own bucket before 8 Dec 2026. Their files move over on first use. */
const OLD_CACHES = [
  'stashly-depth-da3-mono-v1',
  'stashly-echo-v1',
  'stashly-paddle-ocr-v6',
  'stashly-tripwire-gliner-v1',
  TRANSFORMERS_CACHE,
]

/** transformers.js's cache type, which it doesn't export by name. */
type CacheInterface = NonNullable<(typeof TransformersEnv)['customCache']>

export interface ModelDownload {
  loaded: number
  total: number
}

/** Called with the size of each piece as it arrives. */
type OnChunk = (bytes: number) => void

async function openCache(name: string): Promise<Cache | null> {
  try {
    return await caches.open(name)
  } catch {
    return null
  }
}

/** The old buckets that exist, each with the URLs a file may be stored under. */
async function oldCopies(spec: AiModelSpec) {
  const found: { name: string; cache: Cache; url: string }[] = []
  for (const name of OLD_CACHES) {
    try {
      if (!(await caches.has(name))) continue
    } catch {
      return found
    }
    const cache = await openCache(name)
    if (!cache) continue
    // transformers.js loaded these from `main` before they were pinned. Their
    // content is checked, so where they came from doesn't matter.
    const revisions = name === TRANSFORMERS_CACHE ? [spec.revision, 'main'] : [spec.revision]
    for (const revision of revisions) {
      const url = modelUrl({ ...spec, revision })
      if (await cache.match(url)) found.push({ name, cache, url })
    }
  }
  return found
}

/** @throws When the bytes aren't the declared file. */
async function verify(spec: AiModelSpec, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  if (bytes.length !== spec.bytes) {
    throw new Error(`${spec.file} is ${bytes.length} bytes, expected ${spec.bytes}`)
  }
  // Missing in an insecure context, which has no Cache Storage or WebGPU either.
  if (!globalThis.crypto?.subtle) return
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (sha256 !== spec.sha256) throw new Error(`${spec.file} failed its SHA-256 check`)
}

/** Stores a verified file and drops the same repo's other revisions. False when it couldn't. */
async function store(spec: AiModelSpec, bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const cache = await openCache(MODEL_CACHE)
  if (!cache) return false
  try {
    await cache.put(
      modelUrl(spec),
      new Response(bytes, {
        headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) },
      })
    )
    const repo = `https://huggingface.co/${spec.repo}/resolve/`
    for (const { url } of await cache.keys()) {
      if (url.startsWith(repo) && !url.startsWith(`${repo}${spec.revision}/`)) await cache.delete(url)
    }
    return true
  } catch (error) {
    console.warn(`[ai] could not store ${spec.file}`, error)
    return false
  }
}

async function readStored(spec: AiModelSpec): Promise<Uint8Array<ArrayBuffer> | null> {
  const cache = await openCache(MODEL_CACHE)
  const hit = await cache?.match(modelUrl(spec))
  if (!hit) return null
  const bytes = new Uint8Array(await hit.arrayBuffer())
  if (bytes.length === spec.bytes) return bytes
  await cache?.delete(modelUrl(spec))
  return null
}

/** The file from an old bucket, moved to the shared one, or null when no copy matches. */
async function adoptOldCopy(spec: AiModelSpec): Promise<Uint8Array<ArrayBuffer> | null> {
  let adopted: Uint8Array<ArrayBuffer> | null = null
  for (const { name, cache, url } of await oldCopies(spec)) {
    const bytes = new Uint8Array(await (await cache.match(url))!.arrayBuffer())
    const matches = await verify(spec, bytes).then(
      () => true,
      () => false
    )
    // Keep the old copy only when it is good and there is no room for a new one.
    if (matches && !adopted) {
      adopted = bytes
      if (!(await store(spec, bytes))) return adopted
    }
    await cache.delete(url)
    if (name !== TRANSFORMERS_CACHE && (await cache.keys()).length === 0) await caches.delete(name)
  }
  return adopted
}

/** How long a download may bring nothing before it counts as stalled. */
export const DOWNLOAD_STALL_MS = 30_000

class StalledDownloadError extends Error {}

async function downloadOnce(spec: AiModelSpec, onChunk?: OnChunk): Promise<Uint8Array<ArrayBuffer>> {
  const stalled = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const restartTimer = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () => stalled.abort(new StalledDownloadError(`${spec.file} stopped downloading`)),
      DOWNLOAD_STALL_MS
    )
  }
  restartTimer()
  try {
    const response = await fetch(modelUrl(spec), { signal: stalled.signal })
    if (!response.ok || !response.body) throw new Error(`${spec.file} answered ${response.status}`)
    const bytes = new Uint8Array(spec.bytes)
    let offset = 0
    const reader = response.body.getReader()
    for (;;) {
      restartTimer()
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) {
        void reader.cancel().catch(() => {})
        throw new Error(`${spec.file} is larger than ${spec.bytes} bytes`)
      }
      bytes.set(value, offset)
      offset += value.length
      onChunk?.(value.length)
    }
    return offset === bytes.length ? bytes : bytes.slice(0, offset)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Downloads one file, starting over once if it stalls. A connection can go
 * silent without closing, and `fetch` then waits forever: the model's worker
 * never answers, and every AI job queued in the tab waits behind it.
 */
async function download(spec: AiModelSpec, onChunk?: OnChunk): Promise<Uint8Array<ArrayBuffer>> {
  return retryAsync(() => downloadOnce(spec, onChunk), {
    retries: 1,
    delayMs: 0,
    shouldRetry: (error) => error instanceof StalledDownloadError,
  })
}

/**
 * A model file's bytes: stored, moved from an old bucket, or downloaded and
 * then stored.
 *
 * @param onChunk - From `trackDownload`, to report a download's progress.
 * @throws When the download fails or isn't the declared file.
 *
 * @example
 * const session = await ort.InferenceSession.create(await loadModelFile(DEPTH_MODEL), options)
 */
export async function loadModelFile(spec: AiModelSpec, onChunk?: OnChunk): Promise<Uint8Array<ArrayBuffer>> {
  const local = (await readStored(spec)) ?? (await adoptOldCopy(spec))
  if (local) return local
  const bytes = await download(spec, onChunk)
  await verify(spec, bytes)
  await store(spec, bytes)
  return bytes
}

/** `loadModelFile` for a JSON file. */
export async function loadModelJson<T>(spec: AiModelSpec, onChunk?: OnChunk): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await loadModelFile(spec, onChunk))) as T
}

async function isStored(spec: AiModelSpec): Promise<boolean> {
  const cache = await openCache(MODEL_CACHE)
  if (await cache?.match(modelUrl(spec))) return true
  return (await oldCopies(spec)).length > 0
}

/** Whether loading `files` would download nothing. */
export async function areStored(files: readonly AiModelSpec[]): Promise<boolean> {
  for (const spec of files) if (!(await isStored(spec))) return false
  return true
}

/** At most one report per this many ms: a 352 MB download has thousands of chunks. */
const REPORT_INTERVAL_MS = 100

/**
 * Reports one download across several files, counting only those not stored
 * yet. Pass the returned callback to each `loadModelFile`.
 *
 * @param report - Not called at all when everything is stored.
 */
export async function trackDownload(
  specs: readonly AiModelSpec[],
  report: ((progress: ModelDownload) => void) | undefined
): Promise<OnChunk | undefined> {
  if (!report) return undefined
  const total = await missingBytes(specs)
  let loaded = 0
  let lastReport = 0
  return (bytes) => {
    loaded += bytes
    const now = performance.now()
    if (loaded < total && now - lastReport < REPORT_INTERVAL_MS) return
    lastReport = now
    // A stored copy that turned out damaged downloads on top of the total.
    report({ loaded, total: Math.max(total, loaded) })
  }
}

/** Files that couldn't be stored, held only while transformers.js loads them. */
const held = new Map<string, Uint8Array<ArrayBuffer>>()

/** What transformers.js reads instead of its own cache. Its WASM files stay in its own bucket. */
const transformersCache: CacheInterface = {
  async match(url) {
    const bytes = held.get(url)
    if (bytes) return new Response(bytes, { headers: { 'content-length': String(bytes.length) } })
    const stored = await (await openCache(MODEL_CACHE))?.match(url)
    return stored ?? (await openCache(TRANSFORMERS_CACHE))?.match(url)
  },
  async put(url, response) {
    await (await openCache(TRANSFORMERS_CACHE))?.put(url, response)
  },
}

type Fetch = (typeof TransformersEnv)['fetch']

/** URL prefixes of the models whose files are all declared and checked here. */
const verifiedModels = new Set<string>()

/**
 * Answers 404 for a verified model's files: the declared ones never get here
 * (they are in the cache), so this is one nobody checked. transformers.js skips
 * an optional file and fails on a required one. `local_files_only` would be the
 * obvious way, but it throws unless the library may also read `/models/` from
 * our own server.
 */
function refuseUnverified(original: Fetch): Fetch {
  return async (input, init) => {
    const url = String(input)
    for (const prefix of verifiedModels) {
      if (url.startsWith(prefix)) return new Response(null, { status: 404 })
    }
    return original(input, init)
  }
}

/** Environments already set up, so `fetch` is wrapped once. */
const prepared = new WeakSet<object>()

/**
 * Runs a transformers.js load with all its files already verified. The load
 * must ask for the revision `files` are pinned to; the library can't download
 * anything else of that model itself.
 *
 * The files are fetched before the load rather than by the cache during it:
 * transformers.js ignores an error from a cache and downloads the file itself.
 *
 * @param env - transformers.js's `env`.
 * @param files - Every file the load reads.
 * @throws When a file can't be fetched or fails its check; `load` doesn't run.
 */
export async function withVerifiedFiles<T>(
  env: { useCustomCache: boolean; customCache: CacheInterface | null; fetch: Fetch },
  files: readonly AiModelSpec[],
  report: ((progress: ModelDownload) => void) | undefined,
  load: () => Promise<T>
): Promise<T> {
  if (!prepared.has(env)) {
    prepared.add(env)
    env.useCustomCache = true
    env.customCache = transformersCache
    env.fetch = refuseUnverified(env.fetch)
  }
  for (const { repo, revision } of files) {
    verifiedModels.add(`https://huggingface.co/${repo}/resolve/${revision}/`)
  }
  const onChunk = await trackDownload(files, report)
  const urls = files.map(modelUrl)
  try {
    await Promise.all(
      files.map(async (spec, index) => {
        const url = urls[index]!
        const inCache = async () => (await openCache(MODEL_CACHE))?.match(url)
        if ((await inCache())?.headers.get('content-length') === String(spec.bytes)) return
        const bytes = await loadModelFile(spec, onChunk)
        if (!(await inCache())) held.set(url, bytes)
      })
    )
    return await load()
  } finally {
    for (const url of urls) held.delete(url)
  }
}

/** Each of a model's files once, whichever variants use it. */
function modelFiles(model: AiModel): AiModelSpec[] {
  return [...new Map(model.variants.flat().map((spec) => [modelUrl(spec), spec])).values()]
}

/** How much of a model is stored in this browser, in bytes, whichever variants the files belong to. */
export async function storedBytes(model: AiModel): Promise<number> {
  let bytes = 0
  for (const spec of modelFiles(model)) if (await isStored(spec)) bytes += spec.bytes
  return bytes
}

/** What loading `files` would download, in bytes. */
export async function missingBytes(files: readonly AiModelSpec[]): Promise<number> {
  let bytes = 0
  for (const spec of files) if (!(await isStored(spec))) bytes += spec.bytes
  return bytes
}

/**
 * Downloads the files that aren't stored yet, without loading the model. One at
 * a time: each is held in memory while it's checked.
 *
 * @throws When a download fails, or the browser has no room to keep it.
 */
export async function downloadFiles(
  files: readonly AiModelSpec[],
  report?: (progress: ModelDownload) => void
): Promise<void> {
  const onChunk = await trackDownload(files, report)
  for (const spec of files) if (!(await isStored(spec))) await loadModelFile(spec, onChunk)
  if (!(await areStored(files))) throw new Error('The browser could not store the model')
}

/** Deletes a model's stored files. A loaded copy keeps running; the next load downloads it again. */
export async function evictModel(model: AiModel): Promise<void> {
  const cache = await openCache(MODEL_CACHE)
  for (const spec of modelFiles(model)) {
    await cache?.delete(modelUrl(spec))
    for (const old of await oldCopies(spec)) await old.cache.delete(old.url)
  }
}

/**
 * Asks the browser not to clear this site's storage when the disk runs low.
 * Page only (workers can't ask). Firefox shows a prompt, so call it when
 * someone just asked for a model, not on page load.
 *
 * @returns Whether storage is persistent now.
 */
export async function keepModelsStored(): Promise<boolean> {
  try {
    const { storage } = navigator
    return (await storage.persisted()) || (await storage.persist())
  } catch {
    return false
  }
}
