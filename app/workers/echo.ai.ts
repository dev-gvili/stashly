/**
 * Main-thread client of `echo.worker.ts`: reads a text aloud with BlueV3.
 *
 * Each chunk is one job on the shared AI queue (`background`), so an
 * interactive job never waits behind more than one sentence. G2P runs on the
 * CPU and is sent outside the queue. A worker that reports an error, or
 * crashes, is ended and the next call starts a fresh one; it is also ended
 * after a minute without use, which frees its WebGPU memory.
 */
import { BLUE_MODEL, ECHO_JOIN_SILENCE_S, ECHO_SAMPLE_RATE, type EchoVoice } from '@/ai/features/echo/models'
import {
  detectEchoLanguage,
  packChunks,
  splitLatinRuns,
  splitSentences,
  taggedLength,
  type EchoLanguage,
  type EchoSpan,
} from '@/utils/echo-text'
import { enqueue, gpuModelEnded, type AiPriority, type GpuModel } from './ai-queue'
import type { EchoProgress, EchoRequest, EchoResponse } from './echo.worker'

export const ECHO_IDLE_RELEASE_MS = 60_000

type Reply<T extends EchoResponse['type']> = Extract<EchoResponse, { type: T }>
type Request = EchoRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (r: EchoResponse) => void; reject: (e: Error) => void }>()
let idleTimer: ReturnType<typeof setTimeout> | null = null
let downloadListener: ((progress: { loaded: number; total: number }) => void) | null = null

const gpuModel: GpuModel = {
  id: BLUE_MODEL.id,
  vramMB: BLUE_MODEL.vramMB!,
  release: () => worker && discardWorker(worker, 'room for another model'),
  // G2P runs in the same worker but outside the queue: ending it then would
  // fail the narration.
  busy: () => pending.size > 0,
}

function discardWorker(ending: Worker, reason: string) {
  if (worker !== ending) return
  worker = null
  gpuModelEnded(gpuModel)
  ending.terminate()
  for (const request of pending.values()) request.reject(new Error(`Echo worker ended: ${reason}`))
  pending.clear()
  console.warn(`[echo] worker ended after: ${reason}`)
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./echo.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = (event: MessageEvent<EchoResponse | EchoProgress>) => {
    const message = event.data
    if (message.type === 'progress') return downloadListener?.({ loaded: message.loaded, total: message.total })
    const request = pending.get(message.id)
    if (!request) return
    pending.delete(message.id)
    if (message.type !== 'error') return request.resolve(message)
    request.reject(new Error(message.message))
    discardWorker(started, message.message)
  }
  started.onerror = (event) => discardWorker(started, event.message || 'worker error')
  worker = started
  return started
}

function scheduleRelease() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (worker && pending.size === 0) discardWorker(worker, 'idle')
  }, ECHO_IDLE_RELEASE_MS)
}

function send<T extends EchoResponse['type']>(message: Request): Promise<Reply<T>> {
  const target = getWorker()
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (r: EchoResponse) => void, reject })
    target.postMessage({ ...message, id } as EchoRequest)
  })
}

/** One sentence's place in the narration, for highlighting. */
export interface EchoSegment {
  /** The sentence as it appears in the source text. */
  text: string
  start: number
  end: number
}

export interface Narration {
  lang: EchoLanguage
  voice: EchoVoice
  samples: Float32Array
  sampleRate: number
  segments: EchoSegment[]
  /** Wall time spent, and the part spent loading models (first use). */
  ms: number
  loadMs: number
}

export interface ReadAloudOptions {
  voice: EchoVoice
  signal?: AbortSignal
  priority?: AiPriority
  /** Called before the first sentence (0) and after each one with how many are done. */
  onProgress?: (done: number, total: number) => void
  /** Called while model files download for the first time, with bytes so far and in all. */
  onDownload?: (progress: { loaded: number; total: number }) => void
}

/**
 * Reads `text` aloud: language check, sentences, G2P, BlueV3 one chunk at a
 * time, joined with BlueV3's 0.1 s of silence.
 *
 * @returns null when Echo doesn't read the text's language.
 * @throws When a model fails, or `signal` aborts (an `AbortError`).
 */
export async function readAloud(text: string, { voice, signal, priority = 'background', onProgress, onDownload }: ReadAloudOptions): Promise<Narration | null> {
  const lang = detectEchoLanguage(text)
  if (!lang) return null
  const started = performance.now()
  let loadMs = 0
  const sentences = splitSentences(text)
  const silence = Math.round(ECHO_JOIN_SILENCE_S * ECHO_SAMPLE_RATE)
  const parts: Float32Array[] = []
  const segments: EchoSegment[] = []
  let cursor = 0
  downloadListener = onDownload ?? null
  onProgress?.(0, sentences.length)
  try {
    for (const [index, sentence] of sentences.entries()) {
      signal?.throwIfAborted()
      const spans: EchoSpan[] = splitLatinRuns(sentence, lang)
      const g2p = await send<'ipa'>({ type: 'phonemize', spans })
      loadMs += g2p.loadMs ?? 0
      const start = cursor / ECHO_SAMPLE_RATE
      for (const [piece, ipa] of packChunks([g2p.ipa], (s) => taggedLength(s, lang)).entries()) {
        signal?.throwIfAborted()
        const audio = await enqueue(() => send<'audio'>({ type: 'synthesize', ipa, lang, voice, seed: index * 1000 + piece + 1 }), priority, gpuModel)
        loadMs += audio.loadMs ?? 0
        parts.push(audio.samples, new Float32Array(silence))
        cursor += audio.samples.length + silence
      }
      segments.push({ text: sentence, start, end: (cursor - silence) / ECHO_SAMPLE_RATE })
      onProgress?.(index + 1, sentences.length)
    }
  } finally {
    downloadListener = null
    scheduleRelease()
  }
  const samples = new Float32Array(Math.max(0, cursor - silence))
  let offset = 0
  for (const part of parts) {
    if (offset >= samples.length) break
    samples.set(part.subarray(0, samples.length - offset), offset)
    offset += part.length
  }
  return { lang, voice, samples, sampleRate: ECHO_SAMPLE_RATE, segments, ms: Math.round(performance.now() - started), loadMs }
}
