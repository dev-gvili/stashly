/**
 * Dedicated worker that turns the sound of an audio or video file into CLAP
 * vectors, one per 10 s window every 5 s (Earmark, `app/ai/features/earmark/`).
 *
 * CLAP A (`Xenova/clap-htsat-unfused`, Apache-2.0) won the model test on the
 * owner's clips (`docs/measurements/earmark-model-test-2026-12-11.md`). Its
 * audio tower runs fp16 on WebGPU, or q8 on WASM where WebGPU or `shader-f16`
 * is missing; `earmark.ai.ts` picks the variant and says which.
 *
 * The file is read here, a chunk at a time, from the uploaded `Blob` or from
 * ranged reads of the stored object, and decoded here too (`audio-stream.ts`),
 * so a two-hour recording never sits in the page's memory.
 *
 * It schedules nothing. `earmark.ai.ts` runs each batch as one job on the
 * main-thread `ai-queue` and waits for this worker's reply. The open stream is
 * kept between batches; a batch that asks to start elsewhere (the worker was
 * ended and started again) opens a fresh one and skips to that point.
 *
 * Protocol: an `embed` request answers `progress` messages only if it set
 * `wantsProgress` and loaded the model, then exactly one `batch`,
 * `unsupported` or `error` with the same `id`. A `close` answers `closed`.
 */
import {
  AutoProcessor,
  ClapAudioModelWithProjection,
  env,
  type PreTrainedModel,
  type Processor,
  type Tensor,
} from '@huggingface/transformers'
import { CLAP_AUDIO_MODEL, EARMARK_DIMS } from '@/ai/features/earmark/models'
import {
  streamAudioWindows,
  UnsupportedAudioError,
} from '@/ai/features/earmark/audio-stream'
import { nextWindowBatch } from '@/ai/features/earmark/moments'
import { withVerifiedFiles, type ModelDownload } from '@/ai/model-cache'
import type { AudioWindow } from '@/utils/audio-pcm'
import {
  blobSource,
  openRangedSource,
  type ByteSource,
} from '@/utils/video-container'
import { createModelCache } from './ai-queue'

/** Where the file's bytes are: the upload itself, or a signed URL to the stored object. */
export type EarmarkSource =
  { kind: 'blob'; blob: Blob } | { kind: 'url'; url: string }

export type EarmarkRequest =
  | {
      type: 'embed'
      id: number
      /** One per run: the stream kept open between its batches. */
      streamId: string
      source: EarmarkSource
      /** Seconds; windows that start earlier are skipped. */
      startAt: number
      /** Index into `CLAP_AUDIO_MODEL.variants`. */
      variant: number
      wantsProgress?: boolean
    }
  | { type: 'close'; id: number; streamId: string }

export interface EarmarkMoment {
  tStart: number
  tEnd: number
  /** `EARMARK_DIMS` floats, as the model gave them. */
  vector: Float32Array
}

export interface EarmarkBatchTiming {
  /** Reading and decoding, in ms. */
  readMs: number
  /** The audio tower, in ms. */
  embedMs: number
}

export type EarmarkResponse =
  | { type: 'progress'; id: number; progress: unknown }
  | {
      type: 'batch'
      id: number
      moments: EarmarkMoment[]
      /** Windows read and left out as silence. */
      silent: number
      done: boolean
      nextStart: number
      timing: EarmarkBatchTiming
    }
  /** The file's sound can't be read here (`UnsupportedAudioError`); the model is fine. */
  | { type: 'unsupported'; id: number; message: string }
  | { type: 'closed'; id: number }
  | { type: 'error'; id: number; message: string }

interface Encoder {
  processor: Processor
  model: PreTrainedModel
}

/**
 * Loads the feature extractor and the audio tower of the chosen variant on
 * first use. A failed load is forgotten, so the next batch retries it.
 */
const encoder = createModelCache(
  async (
    requestId: number,
    variant: number,
    wantsProgress: boolean
  ): Promise<Encoder> => {
    const files = CLAP_AUDIO_MODEL.variants[variant]
    const weights = files?.find((file) => file.dtype !== null)
    if (!files || !weights) throw new Error(`No CLAP audio variant ${variant}`)
    const report = wantsProgress
      ? (progress: ModelDownload) =>
          post({
            type: 'progress',
            id: requestId,
            progress: { status: 'progress', ...progress },
          })
      : undefined
    const { repo, revision } = weights
    const [processor, model] = await withVerifiedFiles(env, files, report, () =>
      Promise.all([
        AutoProcessor.from_pretrained(repo, { revision }),
        ClapAudioModelWithProjection.from_pretrained(repo, {
          revision,
          device: weights.backend,
          dtype: weights.dtype === 'fp16' ? 'fp16' : 'q8',
        }),
      ])
    )
    return { processor: processor as Processor, model }
  },
  ({ model }) => model.dispose()
)

interface OpenStream {
  id: string
  windows: AsyncGenerator<AudioWindow>
  /** Where the next batch of this stream starts. */
  position: number
  /** The signed URL a stored file is read through; a later batch may bring a fresh one. */
  url: { current: string } | null
}

let stream: OpenStream | null = null

function post(message: EarmarkResponse, transfer: Transferable[] = []) {
  ;(self as unknown as Worker).postMessage(message, transfer)
}

async function closeStream() {
  const open = stream
  stream = null
  // Ends the decoder (`decodeToMono`'s `finally` closes it).
  await open?.windows.return(undefined).catch(() => {})
}

/** The open stream for this request, or a fresh one that skips to `startAt`. */
async function streamFor(
  request: Extract<EarmarkRequest, { type: 'embed' }>
): Promise<OpenStream> {
  const { source } = request
  if (stream?.id === request.streamId && stream.position === request.startAt) {
    // The same stream with a newer signed URL: later reads use it.
    if (source.kind === 'url' && stream.url) stream.url.current = source.url
    return stream
  }
  await closeStream()
  let url: OpenStream['url'] = null
  let bytes: ByteSource
  if (source.kind === 'url') {
    const held = { current: source.url }
    url = held
    bytes = await openRangedSource(() => held.current)
  } else {
    bytes = blobSource(source.blob)
  }
  const windows = streamAudioWindows(bytes)
  stream = { id: request.streamId, windows, position: request.startAt, url }
  return stream
}

async function embedWindow(
  { processor, model }: Encoder,
  samples: Float32Array
): Promise<Float32Array> {
  const inputs = await processor(samples)
  const { audio_embeds } = (await model(inputs)) as { audio_embeds: Tensor }
  const data = audio_embeds.data as Float32Array
  if (data.length !== EARMARK_DIMS)
    throw new Error(`CLAP gave ${data.length} values, not ${EARMARK_DIMS}`)
  // A copy: the output tensor's buffer may be reused by the next run.
  return new Float32Array(data)
}

async function embed(request: Extract<EarmarkRequest, { type: 'embed' }>) {
  const { id, variant, wantsProgress = false } = request
  // Model first: a load failure shouldn't leave a decoder open.
  const loaded = await encoder.get(id, variant, wantsProgress)
  const open = await streamFor(request)

  const readStart = performance.now()
  const batch = await nextWindowBatch(open.windows, request.startAt)
  const readMs = performance.now() - readStart
  open.position = batch.nextStart

  const embedStart = performance.now()
  const moments: EarmarkMoment[] = []
  try {
    for (const window of batch.windows) {
      moments.push({
        tStart: window.start,
        tEnd: window.end,
        vector: await embedWindow(loaded, window.samples),
      })
    }
  } catch (err) {
    // A lost device drops the model; the page also ends this worker on any error.
    encoder.failed(err)
    await closeStream()
    throw err
  }
  if (batch.done) await closeStream()
  post(
    {
      type: 'batch',
      id,
      moments,
      silent: batch.silent,
      done: batch.done,
      nextStart: batch.nextStart,
      timing: { readMs, embedMs: performance.now() - embedStart },
    },
    moments.map(({ vector }) => vector.buffer)
  )
}

self.onmessage = async (event: MessageEvent<EarmarkRequest>) => {
  const request = event.data
  if (request.type === 'close') {
    if (stream?.id === request.streamId) await closeStream()
    post({ type: 'closed', id: request.id })
    return
  }
  try {
    await embed(request)
  } catch (err) {
    if (err instanceof UnsupportedAudioError) {
      await closeStream()
      post({ type: 'unsupported', id: request.id, message: err.message })
      return
    }
    await closeStream()
    post({
      type: 'error',
      id: request.id,
      message: err instanceof Error ? err.message : String(err),
    })
  }
}
