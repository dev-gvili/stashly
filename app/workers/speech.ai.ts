/**
 * Speech to text in the browser: the page's client of `speech.worker.ts`.
 *
 * TinyASR runs on the processor, so it stays off the shared `ai-queue`, like
 * Tesseract: a search typed meanwhile never waits for a bite of speech. The
 * worker does one bite at a time whatever is asked of it, so two recordings
 * take turns and never use two processor cores.
 *
 * This is the plug for a speech model. Whisper, the backup, would answer the
 * same call from its own worker (`docs/speech-plan.md`).
 *
 * A worker that reports an error or crashes is ended, and the next run starts
 * a fresh one. After 60 s unused it is ended too, which gives its memory back.
 */
import { UnsupportedAudioError } from '@/ai/features/earmark/audio-stream'
import { sourceIsStale } from '@/ai/features/earmark/api'
import type { SpeechResume } from '@/ai/features/transcribe/transcription'
import { createDebouncer } from '@/utils/debounce'
import type { SpeechWord } from '@/utils/speech'
import type {
  SpeechRequest,
  SpeechResponse,
  SpeechSource,
} from './speech.worker'

export type { SpeechResume, SpeechSource }

/** How long the model stays loaded after its last bite. Same as the other models. */
export const SPEECH_IDLE_RELEASE_MS = 60_000

export type TranscribeResult =
  | { status: 'transcribed'; language: string; seconds: number }
  /** Nobody speaks in it. */
  | { status: 'no-speech'; seconds: number }
  /** Speech in a language no pack writes. */
  | { status: 'other-language'; language: string }

export interface TranscribeOptions {
  /** Called with each bite's words, in order. The next bite waits for it. */
  onWords: (
    words: SpeechWord[],
    info: { heardTo: number; language: string }
  ) => Promise<void> | void
  /** Goes on where the saved text ends. */
  resume?: SpeechResume
  signal?: AbortSignal
  /** Model download progress, on first use. */
  onProgress?: (progress: unknown) => void
  /** A fresh signed URL for a `url` source, asked for when the current one gets old. */
  refreshSource?: () => Promise<SpeechSource>
}

// ── Worker client ─────────────────────────────────────────────────────────

type Reply = Extract<SpeechResponse, { type: 'bite' | 'closed' }>

interface PendingRequest {
  resolve: (reply: Reply) => void
  reject: (error: Error) => void
  onProgress?: (progress: unknown) => void
}

let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<number, PendingRequest>()
let openRuns = 0
const idleRelease = createDebouncer()

function endWorker(target: Worker, error: Error) {
  if (worker === target) worker = null
  for (const request of pending.values()) request.reject(error)
  pending.clear()
  target.terminate()
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('./speech.worker.ts', import.meta.url), {
    type: 'module',
  })
  started.onmessage = ({ data: message }: MessageEvent<SpeechResponse>) => {
    const request = pending.get(message.id)
    if (!request) return
    if (message.type === 'progress') {
      request.onProgress?.(message.progress)
      return
    }
    pending.delete(message.id)
    if (message.type === 'bite' || message.type === 'closed') {
      request.resolve(message)
      return
    }
    if (message.type === 'unsupported') {
      request.reject(new UnsupportedAudioError(message.message))
      return
    }
    const error = new Error(message.message)
    request.reject(error)
    endWorker(started, error)
  }
  started.onerror = (event) =>
    endWorker(started, new Error(`Speech worker failed: ${event.message}`))
  worker = started
  return started
}

function ask(
  request: SpeechRequest,
  onProgress?: (progress: unknown) => void
): Promise<Reply> {
  const target = getWorker()
  return new Promise<Reply>((resolve, reject) => {
    pending.set(request.id, { resolve, reject, onProgress })
    target.postMessage(request)
  })
}

/** Ends the worker and frees its memory, unless a recording is being written. */
export function releaseSpeechModel(): void {
  if (worker && openRuns === 0)
    endWorker(worker, new Error('Speech model released'))
}

/**
 * Writes down the speech in an audio or video file, about 30 s of sound at a
 * time.
 *
 * @throws {UnsupportedAudioError} When the file's sound can't be read here.
 * @throws When the model breaks, `onWords` throws, or `signal` aborts.
 *
 * @example
 * const result = await transcribeSpeech({ kind: 'blob', blob: file }, {
 *   onWords: (words) => save(words),
 * })
 */
export async function transcribeSpeech(
  source: SpeechSource,
  { onWords, resume, signal, onProgress, refreshSource }: TranscribeOptions
): Promise<TranscribeResult> {
  const streamId = crypto.randomUUID()
  let current = source
  let sourcedAt = Date.now()
  let written = 0
  openRuns++
  try {
    for (;;) {
      signal?.throwIfAborted()
      if (refreshSource && sourceIsStale(current, sourcedAt, Date.now())) {
        current = await refreshSource()
        sourcedAt = Date.now()
      }
      const reply = await ask(
        {
          type: 'bite',
          id: nextRequestId++,
          streamId,
          source: current,
          resume,
          wantsProgress: onProgress !== undefined,
        },
        onProgress
      )
      if (reply.type !== 'bite')
        throw new Error('Speech worker answered out of turn')
      const { words, language, supported, heardTo, done } = reply.bite
      if (!supported) return { status: 'other-language', language: language! }
      if (words.length) await onWords(words, { heardTo, language: language! })
      written += words.length
      if (!done) continue
      return written === 0
        ? { status: 'no-speech', seconds: heardTo }
        : { status: 'transcribed', language: language!, seconds: heardTo }
    }
  } finally {
    openRuns--
    // Ends the decoder if the run stopped early; nothing to do once it finished.
    if (worker)
      void ask({ type: 'close', id: nextRequestId++, streamId }).catch(() => {})
    idleRelease.call(releaseSpeechModel, SPEECH_IDLE_RELEASE_MS)
  }
}
