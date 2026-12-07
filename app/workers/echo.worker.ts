/**
 * Dedicated worker that reads text aloud for Echo: G2P (RenikudPlus on WASM
 * for Hebrew, numbers spelled out first; eSpeak NG through
 * `phonemizer` for English) and BlueV3 on
 * WebGPU. A worker for PaddleOCR's reasons: after a GPU reset ONNX Runtime
 * stays broken, and ending the worker discards its runtime and device.
 *
 * The worker schedules nothing: `echo.ai.ts` sends one chunk at a time as one
 * job on the main-thread `ai-queue`. G2P runs on the CPU, so it is a separate
 * request the client sends outside the queue.
 *
 * Protocol: one `EchoRequest` in, exactly one reply with the same `id` back.
 */
import * as ort from 'onnxruntime-web/webgpu'
import { modelUrl, type AiModelSpec } from '@/ai/models'
import {
  ECHO_BLUE,
  ECHO_CFG_SCALE,
  ECHO_FLOW_STEPS,
  ECHO_LATENT_CHANNELS,
  ECHO_LATENT_FRAME,
  ECHO_RENIKUD,
  ECHO_SAMPLE_RATE,
  voiceSpec,
  type EchoVoice,
} from '@/ai/features/echo/models'
import { encodeTagged, limitPeak, type EchoLanguage, type EchoSpan } from '@/utils/echo-text'
import { normalizeHebrewNumbers } from '@/utils/hebrew-numbers'
import {
  decodeRenikud,
  normalizeHebrewGraphemes,
  parseRenikudMeta,
  readOnnxMetadata,
  renikudTokens,
  type RenikudMeta,
} from '@/utils/renikud'

/** Cache Storage bucket; rename it when a pinned revision changes. */
const MODEL_CACHE = 'stashly-echo-v1'

export type EchoRequest =
  | { id: number; type: 'phonemize'; spans: EchoSpan[] }
  | { id: number; type: 'synthesize'; ipa: string; lang: EchoLanguage; voice: EchoVoice; seed: number }

export type EchoResponse =
  | { id: number; type: 'ipa'; ipa: string; loadMs?: number; ms: number }
  | {
      id: number
      type: 'audio'
      /** Mono PCM at `ECHO_SAMPLE_RATE`, transferred. */
      samples: Float32Array
      /** The duration predictor's length in seconds, after the voice's pace. */
      seconds: number
      tokens: number
      loadMs?: number
      ms: number
    }
  | { id: number; type: 'error'; message: string }

/** Sent without an id while a load step downloads model files for the first time. */
export type EchoProgress = { type: 'progress'; loaded: number; total: number }

/** Download progress across the files one load step still has to fetch, posted to the client. */
let progress: { loaded: number; total: number } | null = null

async function isCached(spec: AiModelSpec): Promise<boolean> {
  try {
    return (await (await caches.open(MODEL_CACHE)).match(modelUrl(spec))) !== undefined
  } catch {
    return false
  }
}

/** Starts counting a load step's downloads: the bytes of the files not cached yet. */
async function beginDownloads(specs: AiModelSpec[]) {
  let total = 0
  for (const spec of specs) if (!(await isCached(spec))) total += spec.bytes
  progress = total > 0 ? { loaded: 0, total } : null
}

function reportProgress() {
  if (progress) self.postMessage({ type: 'progress', loaded: progress.loaded, total: progress.total } satisfies EchoProgress)
}

async function fetchBytes(spec: AiModelSpec): Promise<Uint8Array> {
  const url = modelUrl(spec)
  let cache: Cache | null = null
  try {
    cache = await caches.open(MODEL_CACHE)
    const hit = await cache.match(url)
    if (hit) return new Uint8Array(await hit.arrayBuffer())
  } catch {
    // No Cache Storage: download each time.
  }
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`${spec.file} answered ${response.status}`)
  const bytes = new Uint8Array(spec.bytes)
  let offset = 0
  let lastReport = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (offset + value.length > bytes.length) throw new Error(`${spec.file} is larger than ${spec.bytes} bytes`)
    bytes.set(value, offset)
    offset += value.length
    if (progress) {
      progress.loaded += value.length
      if (performance.now() - lastReport > 250) {
        lastReport = performance.now()
        reportProgress()
      }
    }
  }
  if (offset !== spec.bytes) throw new Error(`${spec.file} is ${offset} bytes, expected ${spec.bytes}`)
  reportProgress()
  if (cache) await cache.put(url, new Response(bytes)).catch(() => {})
  return bytes
}

const json = async <T>(spec: AiModelSpec): Promise<T> => JSON.parse(new TextDecoder().decode(await fetchBytes(spec))) as T

interface Blue {
  dp: ort.InferenceSession
  te: ort.InferenceSession
  vf: ort.InferenceSession
  voc: ort.InferenceSession
  charToId: Record<string, number>
  padId: number
}

interface Voice {
  ttl: Float32Array
  dp: Float32Array
  speedScale: Partial<Record<EchoLanguage, number>>
}

let bluePromise: Promise<Blue> | null = null
let renikudPromise: Promise<{ session: ort.InferenceSession; meta: RenikudMeta }> | null = null
const voices = new Map<EchoVoice, Promise<Voice>>()

function loadBlue(): Promise<Blue> {
  bluePromise ??= (async () => {
    ort.env.logLevel = 'error'
    await beginDownloads([ECHO_BLUE.durationPredictor, ECHO_BLUE.textEncoder, ECHO_BLUE.vectorEstimator, ECHO_BLUE.vocoder, ECHO_BLUE.vocab])
    const options: ort.InferenceSession.SessionOptions = { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }
    // One after the other: ORT's WebGPU backend rejects a second session while one is being created.
    const dp = await ort.InferenceSession.create(await fetchBytes(ECHO_BLUE.durationPredictor), options)
    const te = await ort.InferenceSession.create(await fetchBytes(ECHO_BLUE.textEncoder), options)
    const vf = await ort.InferenceSession.create(await fetchBytes(ECHO_BLUE.vectorEstimator), options)
    const voc = await ort.InferenceSession.create(await fetchBytes(ECHO_BLUE.vocoder), options)
    if (!vf.inputNames.includes('cfg_scale')) throw new Error('BlueV3 vector estimator has no cfg_scale input')
    const vocab = await json<{ char_to_id: Record<string, number>; pad_id?: number }>(ECHO_BLUE.vocab)
    return { dp, te, vf, voc, charToId: vocab.char_to_id, padId: vocab.pad_id ?? 0 }
  })()
  bluePromise.catch(() => (bluePromise = null))
  return bluePromise
}

function loadVoice(voice: EchoVoice): Promise<Voice> {
  let promise = voices.get(voice)
  if (!promise) {
    promise = json<{ style_ttl: { data: unknown[] }; style_dp: { data: unknown[] }; speed_scale?: Voice['speedScale'] }>(voiceSpec(voice)).then((v) => ({
      ttl: Float32Array.from(v.style_ttl.data.flat(Infinity) as number[]),
      dp: Float32Array.from(v.style_dp.data.flat(Infinity) as number[]),
      speedScale: v.speed_scale ?? {},
    }))
    promise.catch(() => voices.delete(voice))
    voices.set(voice, promise)
  }
  return promise
}

function loadRenikud() {
  renikudPromise ??= (async () => {
    await beginDownloads([ECHO_RENIKUD])
    const bytes = await fetchBytes(ECHO_RENIKUD)
    const meta = parseRenikudMeta(readOnnxMetadata(bytes))
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
    return { session, meta }
  })()
  renikudPromise.catch(() => (renikudPromise = null))
  return renikudPromise
}

async function phonemizeHebrew(text: string): Promise<string> {
  const { session, meta } = await loadRenikud()
  // Digits first, as renikud_onnx.py does: the model never saw one.
  const { chars, ids } = renikudTokens(normalizeHebrewGraphemes(normalizeHebrewNumbers(text)), meta)
  const shape = [1, ids.length]
  const feeds: Record<string, ort.Tensor> = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), shape),
    attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape),
  }
  if (session.inputNames.includes('speaker')) {
    feeds.speaker = new ort.Tensor('int64', BigInt64Array.from([0n]), [1])
    feeds.target_speaker = new ort.Tensor('int64', BigInt64Array.from([0n]), [1])
  }
  const out = await session.run(feeds)
  return decodeRenikud(chars, {
    consonant: out.consonant_logits.data as Float32Array,
    vowel: out.vowel_logits.data as Float32Array,
    stress: out.stress_logits.data as Float32Array,
  }, meta)
}

// eSpeak drops punctuation, which BlueV3 reads as pauses: keep it around the phonemized runs.
const PUNCTUATION = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g

async function phonemizeEnglish(text: string): Promise<string> {
  const { phonemize } = await import('phonemizer')
  let out = ''
  let last = 0
  for (const m of text.matchAll(PUNCTUATION)) {
    if (m.index! > last) out += (await phonemize(text.slice(last, m.index), 'en-us')).join(' ')
    out += m[0]
    last = m.index! + m[0].length
  }
  if (last < text.length) out += (await phonemize(text.slice(last), 'en-us')).join(' ')
  return out
}

/** A seeded normal sample per latent value, so a chunk re-read gives the same audio. */
function seededNoise(n: number, seed: number): Float32Array {
  let s = seed >>> 0 || 1
  const uniform = () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) + 0.5) / 4_294_967_296
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i += 2) {
    const r = Math.sqrt(-2 * Math.log(uniform()))
    const a = 2 * Math.PI * uniform()
    out[i] = r * Math.cos(a)
    if (i + 1 < n) out[i + 1] = r * Math.sin(a)
  }
  return out
}

async function synthesize(ipa: string, lang: EchoLanguage, voiceName: EchoVoice, seed: number) {
  const blue = await loadBlue()
  const voice = await loadVoice(voiceName)
  const ids = encodeTagged(ipa, lang, blue.charToId, blue.padId)
  const L = ids.length
  const textIds = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, L])
  const textMask = new ort.Tensor('float32', new Float32Array(L).fill(1), [1, 1, L])
  const styleTtl = new ort.Tensor('float32', voice.ttl, [1, 50, 256])
  const styleDp = new ort.Tensor('float32', voice.dp, [1, 8, 16])
  const dpOut = await blue.dp.run({ text_ids: textIds, style_dp: styleDp, text_mask: textMask })
  const raw = (dpOut[blue.dp.outputNames[0]].data as Float32Array)[0]
  const seconds = raw / Math.max(voice.speedScale[lang] ?? 1, 1e-6)
  const teOut = await blue.te.run({ text_ids: textIds, style_ttl: styleTtl, text_mask: textMask })
  const textEmb = teOut[blue.te.outputNames[0]]
  const frames = Math.max(1, Math.ceil(Math.floor(seconds * ECHO_SAMPLE_RATE) / ECHO_LATENT_FRAME))
  let xt: ort.Tensor = new ort.Tensor('float32', seededNoise(ECHO_LATENT_CHANNELS * frames, seed), [1, ECHO_LATENT_CHANNELS, frames])
  const latentMask = new ort.Tensor('float32', new Float32Array(frames).fill(1), [1, 1, frames])
  const totalStep = new ort.Tensor('float32', Float32Array.from([ECHO_FLOW_STEPS]), [1])
  const cfg = new ort.Tensor('float32', Float32Array.from([ECHO_CFG_SCALE]), [1])
  for (let step = 0; step < ECHO_FLOW_STEPS; step++) {
    const out = await blue.vf.run({
      noisy_latent: xt,
      text_emb: textEmb,
      style_ttl: styleTtl,
      text_mask: textMask,
      latent_mask: latentMask,
      current_step: new ort.Tensor('float32', Float32Array.from([step]), [1]),
      total_step: totalStep,
      cfg_scale: cfg,
    })
    xt = out[blue.vf.outputNames[0]]
  }
  const wav = await blue.voc.run({ [blue.voc.inputNames[0]]: xt })
  const samples = limitPeak(Float32Array.from(wav[blue.voc.outputNames[0]].data as Float32Array))
  return { samples, seconds, tokens: L }
}

self.onmessage = async (event: MessageEvent<EchoRequest>) => {
  const request = event.data
  const started = performance.now()
  const loaded = { blue: bluePromise !== null, renikud: renikudPromise !== null }
  try {
    if (request.type === 'phonemize') {
      const parts: string[] = []
      for (const span of request.spans) parts.push(span.lang === 'he' ? await phonemizeHebrew(span.text) : await phonemizeEnglish(span.text))
      const needsLoad = !loaded.renikud && request.spans.some((s) => s.lang === 'he')
      const reply: EchoResponse = { id: request.id, type: 'ipa', ipa: parts.join(''), ms: Math.round(performance.now() - started), ...(needsLoad ? { loadMs: Math.round(performance.now() - started) } : {}) }
      self.postMessage(reply)
      return
    }
    const { samples, seconds, tokens } = await synthesize(request.ipa, request.lang, request.voice, request.seed)
    const ms = Math.round(performance.now() - started)
    const reply: EchoResponse = { id: request.id, type: 'audio', samples, seconds, tokens, ms, ...(loaded.blue ? {} : { loadMs: ms }) }
    self.postMessage(reply, { transfer: [samples.buffer] })
  } catch (error) {
    self.postMessage({ id: request.id, type: 'error', message: error instanceof Error ? error.message : String(error) } satisfies EchoResponse)
  }
}
