/**
 * Dedicated worker that writes down the speech in an audio or video file
 * (`app/ai/features/transcribe/`): reads the file a piece at a time, decodes
 * it, evens out the volume and runs TinyASR on the processor. An hours-long
 * recording never sits in memory whole, here or on the page.
 *
 * Protocol: a `bite` request answers `progress` messages while a model
 * downloads (only if it set `wantsProgress`), then exactly one `bite`,
 * `unsupported` or `error` with the same `id`. A `close` answers `closed`.
 * Runs with different `streamId`s take turns bite by bite.
 */
import { openAudio } from '@/utils/audio-demux'
import { Resampler } from '@/utils/audio-pcm'
import { SPEECH_SAMPLE_RATE, VolumeLeveler } from '@/utils/speech'
import { blobSource, openRangedSource } from '@/utils/video-container'
import {
  decodeToMono,
  UnsupportedAudioError,
} from '@/ai/features/earmark/audio-stream'
import {
  LANGUAGE_DETECTOR,
  packFor,
  SPEECH_DETECTOR,
  type SpeechPack,
} from '@/ai/features/transcribe/models'
import {
  PIECE_SECONDS,
  Transcription,
  type SpeechBite,
  type SpeechResume,
} from '@/ai/features/transcribe/transcription'
import { startAt } from '@/ai/features/transcribe/start-at'
import { loadModelFile, trackDownload } from '@/ai/model-cache'
import type { AiModelSpec } from '@/ai/models'
import { TinyAsr, type LoadedPack } from './tinyasr/runtime'
import plainUrl from './tinyasr/tinyasr.wasm?url'
import relaxedUrl from './tinyasr/tinyasr-relaxed.wasm?url'

/** Where the file's bytes are: the file itself, or a signed URL to the stored object. */
export type SpeechSource =
  { kind: 'blob'; blob: Blob } | { kind: 'url'; url: string }

export type SpeechRequest =
  | {
      type: 'bite'
      id: number
      streamId: string
      source: SpeechSource
      /** Read by a run's first bite only. */
      resume?: SpeechResume
      wantsProgress: boolean
    }
  | { type: 'close'; id: number; streamId: string }

export type SpeechResponse =
  | { type: 'progress'; id: number; progress: unknown }
  | { type: 'bite'; id: number; bite: SpeechBite }
  /** The file's sound can't be read here; the model is fine. */
  | { type: 'unsupported'; id: number; message: string }
  | { type: 'closed'; id: number }
  | { type: 'error'; id: number; message: string }

const post = (message: SpeechResponse) =>
  (self as unknown as Worker).postMessage(message)

// ── The program and its packs ─────────────────────────────────────────────

type Report = (progress: unknown) => void

/** A stored `.gz` model file, unpacked. */
async function modelBytes(
  file: AiModelSpec,
  onChunk?: (bytes: number) => void
): Promise<Uint8Array> {
  const packed = new Response(await loadModelFile(file, onChunk))
  return new Uint8Array(
    await new Response(
      packed.body!.pipeThrough(new DecompressionStream('gzip'))
    ).arrayBuffer()
  )
}

async function startProgram(): Promise<TinyAsr> {
  const program = async (url: string) => {
    const response = await fetch(url)
    if (!response.ok)
      throw new Error(`TinyASR's program answered ${response.status}`)
    return TinyAsr.start(await response.arrayBuffer())
  }
  try {
    return await program(relaxedUrl)
  } catch (error) {
    // Safari and older browsers have no relaxed SIMD.
    if (!(error instanceof WebAssembly.CompileError)) throw error
    return program(plainUrl)
  }
}

let program: Promise<TinyAsr> | null = null
/** Which runs use each loaded pack, so a pack nobody uses gives its memory back. */
const packs = new Map<
  SpeechPack,
  { loaded: Promise<LoadedPack>; users: Set<string> }
>()

/** The program with its language detector, loaded once. */
function speechProgram(report?: Report): Promise<TinyAsr> {
  return (program ??= (async () => {
    const onChunk =
      report &&
      (await trackDownload([SPEECH_DETECTOR, LANGUAGE_DETECTOR], report))
    const [asr, vad, lid] = await Promise.all([
      startProgram(),
      modelBytes(SPEECH_DETECTOR, onChunk),
      modelBytes(LANGUAGE_DETECTOR, onChunk),
    ])
    asr.loadLanguageDetector(lid, vad)
    return asr
  })())
}

async function usePack(
  asr: TinyAsr,
  streamId: string,
  language: string,
  report?: Report
): Promise<LoadedPack> {
  const pack = packFor(language)!
  const held = packs.get(pack)
  if (held) {
    held.users.add(streamId)
    return held.loaded
  }
  for (const [other, { loaded, users }] of packs) {
    if (users.size) continue
    packs.delete(other)
    asr.freePack(await loaded)
  }
  const loaded = (async () => {
    const onChunk = report && (await trackDownload([pack.weights], report))
    return asr.loadPack(
      await modelBytes(pack.weights, onChunk),
      await modelBytes(SPEECH_DETECTOR)
    )
  })()
  packs.set(pack, { loaded, users: new Set([streamId]) })
  return loaded
}

// ── Sound ─────────────────────────────────────────────────────────────────

/** The file's sound at 16 kHz with even volume, in pieces of `PIECE_SECONDS`. */
async function* soundPieces(
  source: SpeechSource,
  url: { current: string } | null,
  from: number
): AsyncGenerator<Float32Array> {
  const bytes =
    source.kind === 'blob'
      ? blobSource(source.blob)
      : await openRangedSource(() => url!.current)
  const opened = await openAudio(bytes)
  if (!opened)
    throw new UnsupportedAudioError('Not a sound format Stashly reads')
  const { track, begins } = startAt(opened, from)

  const volume = new VolumeLeveler()
  const piece = new Float32Array(PIECE_SECONDS * SPEECH_SAMPLE_RATE)
  let filled = 0
  /** Fills pieces, each evened out as one block. */
  function* take(samples: Float32Array) {
    for (let at = 0; at < samples.length;) {
      const count = Math.min(piece.length - filled, samples.length - at)
      piece.set(samples.subarray(at, at + count), filled)
      filled += count
      at += count
      if (filled < piece.length) continue
      filled = 0
      yield* inPieces(volume.push(piece))
    }
  }

  // Made at the first block's rate, and again if the decoder changes it.
  let rate = 0
  let resampler: Resampler | null = null
  /** Samples still to drop before `from`; known at the first block. */
  let early: number | null = null
  for await (const block of decodeToMono(track)) {
    early ??= Math.round(Math.max(0, from - begins()) * block.sampleRate)
    const dropped = Math.min(early, block.samples.length)
    early -= dropped
    const samples = block.samples.subarray(dropped)
    if (block.sampleRate !== rate) {
      if (resampler) yield* take(resampler.flush())
      rate = block.sampleRate
      resampler =
        rate === SPEECH_SAMPLE_RATE
          ? null
          : new Resampler(rate, SPEECH_SAMPLE_RATE)
    }
    yield* take(resampler ? resampler.push(samples) : samples)
  }
  if (resampler) yield* take(resampler.flush())
  yield* inPieces(volume.push(piece.subarray(0, filled)))
  yield* inPieces(volume.flush())
}

/** Cuts a long block, like the first minute, which comes out at once. */
function* inPieces(samples: Float32Array): Generator<Float32Array> {
  const size = PIECE_SECONDS * SPEECH_SAMPLE_RATE
  for (let at = 0; at < samples.length; at += size)
    yield samples.slice(at, at + size)
}

// ── Runs ──────────────────────────────────────────────────────────────────

interface Run {
  transcription: Transcription
  /** The signed URL the file is read through; a later bite may bring a fresh one. */
  url: { current: string } | null
}

const runs = new Map<string, Run>()

async function closeRun(streamId: string) {
  const run = runs.get(streamId)
  runs.delete(streamId)
  for (const { users } of packs.values()) users.delete(streamId)
  // Ends the decoder too.
  await run?.transcription.close().catch(() => {})
}

async function bite({
  id,
  streamId,
  source,
  resume,
  wantsProgress,
}: Extract<SpeechRequest, { type: 'bite' }>) {
  const report: Report | undefined = wantsProgress
    ? (progress) =>
        post({
          type: 'progress',
          id,
          progress: { status: 'progress', ...(progress as object) },
        })
    : undefined
  let run = runs.get(streamId)
  if (!run) {
    const asr = await speechProgram(report)
    const url = source.kind === 'url' ? { current: source.url } : null
    run = {
      url,
      transcription: new Transcription(
        soundPieces(source, url, resume?.from ?? 0),
        asr,
        (language) => usePack(asr, streamId, language, report),
        resume
      ),
    }
    runs.set(streamId, run)
  }
  if (source.kind === 'url' && run.url) run.url.current = source.url
  const result = await run.transcription.bite()
  if (result.done) await closeRun(streamId)
  post({ type: 'bite', id, bite: result })
}

self.onmessage = async ({ data: request }: MessageEvent<SpeechRequest>) => {
  if (request.type === 'close') {
    await closeRun(request.streamId)
    post({ type: 'closed', id: request.id })
    return
  }
  try {
    await bite(request)
  } catch (error) {
    await closeRun(request.streamId)
    const message = error instanceof Error ? error.message : String(error)
    // The page ends this worker on an `error`, so nothing half-loaded is used again.
    post({
      type: error instanceof UnsupportedAudioError ? 'unsupported' : 'error',
      id: request.id,
      message,
    })
  }
}
