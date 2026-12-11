/**
 * Earmark's model test (plan v2, phase 0), run in a worker so loading a model
 * and embedding audio never block the page. Dev only: the page at
 * `/dev/earmark-bench` starts one worker per candidate and ends it after the
 * run, so each candidate's GPU memory is freed before the next one loads.
 *
 * In: one `BenchRequest` with the candidate, the clips (mono, already at the
 * candidate's sample rate) and the queries. Out: `progress` messages, then one
 * `result` or `error`.
 *
 * Every model file is checked before it runs: weight files by the SHA-256
 * Hugging Face lists, small files by their Git blob id. The result reports
 * each file's SHA-256 so the feature's real declaration can use them.
 */
import {
  AutoConfig,
  AutoModel,
  AutoProcessor,
  AutoTokenizer,
  ClapAudioModelWithProjection,
  ClapTextModelWithProjection,
  env,
  type PreTrainedModel,
  type Processor,
  type Tensor,
} from '@huggingface/transformers'
import {
  BENCH_CANDIDATES,
  type BenchCandidate,
  type BenchCandidateId,
  type BenchFile,
} from '@/ai/features/earmark/bench-models'
import { areStored, MODEL_CACHE, withVerifiedFiles } from '@/ai/model-cache'
import { modelUrl, type AiModelSpec } from '@/ai/models'

export interface BenchClip {
  name: string
  /** Mono samples at the candidate's `sampleRate`. */
  samples: Float32Array
}

export interface BenchQuery {
  text: string
  /** The clip this query should find, by name; null for a query with no right answer. */
  expected: string | null
  language: 'en' | 'he' | 'other'
}

export interface BenchRequest {
  candidate: BenchCandidateId
  clips: BenchClip[]
  queries: BenchQuery[]
  windowSeconds: number
  hopSeconds: number
}

export interface BenchFileReport {
  file: string
  bytes: number
  sha256: string
  checkedBy: 'sha256' | 'git-blob-id'
}

export interface BenchScore {
  query: string
  clip: string
  /** Best cosine similarity over the clip's windows. */
  score: number
  /** Start of the best window, in seconds. */
  atSeconds: number
  /** EmbeddingGemma 2 only: the same, with vectors cut to 512 and re-normalized. */
  score512?: number
}

export interface BenchResult {
  candidate: BenchCandidateId
  /** True when every file was already in the browser's model cache. */
  wasStored: boolean
  /** Download (if any) and checks, in ms. */
  filesMs: number
  /** Creating the ONNX sessions, in ms. */
  loadMs: number
  /** Per query, in ms. */
  queryMs: number[]
  /** Per window, in ms, in clip order. */
  windowMs: number[]
  audioSeconds: number
  /** Seconds of audio embedded per second of work, after the first window. */
  /** First query and first window, run on dummy input before timing: shader compilation and buffer set-up. */
  warmupMs: number
  /** Seconds of audio encoded per second of compute, over every timed window (with the hop, most audio is encoded twice). */
  realtimeFactor: number
  dims: number
  files: BenchFileReport[]
  scores: BenchScore[]
  userAgent: string
  adapter: string | null
}

export type BenchResponse =
  | { type: 'progress'; stage: string; loaded?: number; total?: number }
  | { type: 'result'; result: BenchResult }
  | { type: 'error'; message: string }

function post(message: BenchResponse) {
  ;(self as unknown as Worker).postMessage(message)
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function gitBlobId(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`)
  const whole = new Uint8Array(header.length + bytes.length)
  whole.set(header)
  whole.set(bytes, header.length)
  return hex(await crypto.subtle.digest('SHA-1', whole))
}

/**
 * Fetches a small file kept in Git, checks its blob id and stores it where
 * `withVerifiedFiles` looks first. Returns it as a full `AiModelSpec`.
 *
 * @throws When the file isn't the one the candidate pins, or the browser has no Cache Storage.
 */
async function checkGitFile(candidate: BenchCandidate, file: BenchFile): Promise<AiModelSpec> {
  const spec = { repo: candidate.repo, revision: candidate.revision, file: file.file, bytes: file.bytes, backend: file.backend, dtype: file.dtype, sha256: '' }
  const url = modelUrl(spec)
  const cache = await caches.open(MODEL_CACHE)
  const stored = await cache.match(url)
  let bytes = stored ? new Uint8Array(await stored.arrayBuffer()) : null
  if (!bytes || bytes.length !== file.bytes) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${file.file} answered ${response.status}`)
    bytes = new Uint8Array(await response.arrayBuffer())
  }
  if (bytes.length !== file.bytes) throw new Error(`${file.file} is ${bytes.length} bytes, expected ${file.bytes}`)
  if ((await gitBlobId(bytes)) !== file.gitSha1) throw new Error(`${file.file} failed its Git blob id check`)
  await cache.put(
    url,
    new Response(bytes, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) } })
  )
  return { ...spec, sha256: hex(await crypto.subtle.digest('SHA-256', bytes)) }
}

interface Loaded {
  embedQueries(texts: string[]): Promise<Float32Array[]>
  embedWindow(samples: Float32Array): Promise<Float32Array>
  dims: number
  dispose(): Promise<void>
}

function rows(tensor: Tensor): Float32Array[] {
  const [count, dims] = tensor.dims as [number, number]
  const data = tensor.data as Float32Array
  return Array.from({ length: count }, (_, row) => data.slice(row * dims, (row + 1) * dims))
}

async function loadClap(candidate: BenchCandidate): Promise<Loaded> {
  const { repo, revision } = candidate
  const [processor, tokenizer, audioModel, textModel] = await Promise.all([
    AutoProcessor.from_pretrained(repo, { revision }),
    AutoTokenizer.from_pretrained(repo, { revision }),
    ClapAudioModelWithProjection.from_pretrained(repo, {
      revision,
      device: candidate.audioBackend,
      dtype: candidate.audioDtype,
    }),
    ClapTextModelWithProjection.from_pretrained(repo, { revision, device: 'wasm', dtype: candidate.textDtype }),
  ])
  return {
    dims: 512,
    async embedQueries(texts) {
      const inputs = tokenizer(texts, { padding: true, truncation: true })
      const { text_embeds } = (await textModel(inputs)) as { text_embeds: Tensor }
      return rows(text_embeds)
    },
    async embedWindow(samples) {
      const inputs = await (processor as Processor)(samples)
      const { audio_embeds } = (await audioModel(inputs)) as { audio_embeds: Tensor }
      return rows(audio_embeds)[0]!
    },
    async dispose() {
      await Promise.all([audioModel.dispose(), textModel.dispose()])
    },
  }
}

/** Audio-only load: the vision encoder is left out (plan v2, section 1). */
async function loadGemma2(candidate: BenchCandidate): Promise<Loaded> {
  const { repo, revision } = candidate
  const config = await AutoConfig.from_pretrained(repo, { revision })
  ;(config as unknown as { vision_config: unknown }).vision_config = null
  const [processor, model] = await Promise.all([
    AutoProcessor.from_pretrained(repo, { revision }),
    AutoModel.from_pretrained(repo, {
      revision,
      config,
      device: 'webgpu',
      dtype: { model: candidate.textDtype, audio_encoder: candidate.audioDtype },
    }) as Promise<PreTrainedModel>,
  ])
  const call = processor as unknown as (...inputs: unknown[]) => Promise<Record<string, Tensor>>
  return {
    dims: 768,
    async embedQueries(texts) {
      const inputs = await call(texts.map((text) => `task: search result | query: ${text}`))
      const { sentence_embedding } = (await model(inputs)) as { sentence_embedding: Tensor }
      return rows(sentence_embedding)
    },
    async embedWindow(samples) {
      const inputs = await call(null, null, [samples])
      const { sentence_embedding } = (await model(inputs)) as { sentence_embedding: Tensor }
      return rows(sentence_embedding)[0]!
    },
    async dispose() {
      await model.dispose()
    },
  }
}

function cosine(a: Float32Array, b: Float32Array, dims = a.length): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < dims; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  return dot / (Math.sqrt(na * nb) || 1)
}

async function adapterName(): Promise<string | null> {
  try {
    const adapter = await (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { description?: string; vendor?: string; architecture?: string } } | null> } }).gpu?.requestAdapter()
    const info = adapter?.info
    return info ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' · ') : null
  } catch {
    return null
  }
}

async function run(request: BenchRequest): Promise<BenchResult> {
  const candidate = BENCH_CANDIDATES.find(({ id }) => id === request.candidate)
  if (!candidate) throw new Error(`Unknown candidate ${request.candidate}`)
  const { repo, revision } = candidate

  const filesStart = performance.now()
  post({ type: 'progress', stage: 'Checking model files' })
  const lfs: AiModelSpec[] = []
  const gitSpecs: AiModelSpec[] = []
  const reports: BenchFileReport[] = []
  for (const file of candidate.files) {
    if (file.sha256) {
      lfs.push({ repo, revision, file: file.file, bytes: file.bytes, sha256: file.sha256, backend: file.backend, dtype: file.dtype })
    } else {
      const spec = await checkGitFile(candidate, file)
      gitSpecs.push(spec)
      reports.push({ file: file.file, bytes: file.bytes, sha256: spec.sha256, checkedBy: 'git-blob-id' })
    }
  }
  const wasStored = await areStored(lfs)

  let loadStart = 0
  const loaded = await withVerifiedFiles(
    env,
    [...lfs, ...gitSpecs],
    ({ loaded, total }) => post({ type: 'progress', stage: 'Downloading', loaded, total }),
    () => {
      loadStart = performance.now()
      post({ type: 'progress', stage: 'Creating sessions' })
      return candidate.family === 'clap' ? loadClap(candidate) : loadGemma2(candidate)
    }
  )
  const loadMs = performance.now() - loadStart
  const filesMs = loadStart - filesStart
  for (const spec of lfs) {
    // `withVerifiedFiles` refused anything that didn't match.
    reports.push({ file: spec.file, bytes: spec.bytes, sha256: spec.sha256, checkedBy: 'sha256' })
  }

  try {
    // Warm up both encoders on dummy input, so the first timed query and window
    // don't carry WebGPU shader compilation.
    post({ type: 'progress', stage: 'Warming up' })
    const warmupStart = performance.now()
    await loaded.embedQueries(['warm-up'])
    await loaded.embedWindow(new Float32Array(Math.round(request.windowSeconds * candidate.sampleRate)))
    const warmupMs = performance.now() - warmupStart

    post({ type: 'progress', stage: 'Embedding queries' })
    const queryMs: number[] = []
    const queryVectors: Float32Array[] = []
    for (const query of request.queries) {
      const start = performance.now()
      queryVectors.push((await loaded.embedQueries([query.text]))[0]!)
      queryMs.push(performance.now() - start)
    }

    const windowSize = Math.round(request.windowSeconds * candidate.sampleRate)
    const hop = Math.round(request.hopSeconds * candidate.sampleRate)
    const windowMs: number[] = []
    const scores: BenchScore[] = []
    let audioSeconds = 0
    let encodedSeconds = 0
    for (const clip of request.clips) {
      audioSeconds += clip.samples.length / candidate.sampleRate
      const best = request.queries.map(() => ({ score: -Infinity, at: 0, score512: -Infinity }))
      for (let offset = 0; offset < Math.max(clip.samples.length, 1); offset += hop) {
        post({ type: 'progress', stage: `Embedding ${clip.name}`, loaded: offset, total: clip.samples.length })
        const window = clip.samples.subarray(offset, offset + windowSize)
        const start = performance.now()
        const vector = await loaded.embedWindow(window)
        windowMs.push(performance.now() - start)
        encodedSeconds += window.length / candidate.sampleRate
        queryVectors.forEach((query, index) => {
          const score = cosine(query, vector)
          const entry = best[index]!
          if (score > entry.score) Object.assign(entry, { score, at: offset / candidate.sampleRate })
          if (candidate.family === 'gemma2') entry.score512 = Math.max(entry.score512, cosine(query, vector, 512))
        })
        if (offset + windowSize >= clip.samples.length) break
      }
      request.queries.forEach((query, index) => {
        const { score, at, score512 } = best[index]!
        scores.push({
          query: query.text,
          clip: clip.name,
          score,
          atSeconds: at,
          ...(candidate.family === 'gemma2' ? { score512 } : {}),
        })
      })
    }
    const totalWindowMs = windowMs.reduce((sum, ms) => sum + ms, 0)
    return {
      candidate: candidate.id,
      wasStored,
      filesMs,
      loadMs,
      queryMs,
      windowMs,
      audioSeconds,
      warmupMs,
      realtimeFactor: totalWindowMs ? encodedSeconds / (totalWindowMs / 1000) : 0,
      dims: loaded.dims,
      files: reports,
      scores,
      userAgent: navigator.userAgent,
      adapter: await adapterName(),
    }
  } finally {
    await loaded.dispose()
  }
}

self.addEventListener('message', (event: MessageEvent<BenchRequest>) => {
  run(event.data).then(
    (result) => post({ type: 'result', result }),
    (error: unknown) => post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  )
})
