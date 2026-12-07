/**
 * Turns a narration into an Ogg Opus file and saves it beside the item's file
 * (`narration/{itemId}.ogg` + `.json`), so later visits and other devices play
 * it without running a model.
 *
 * Browser only: WebCodecs' `AudioEncoder` does the Opus, `OfflineAudioContext`
 * resamples BlueV3's 44.1 kHz to the 48 kHz Opus encodes at.
 */
import { retryAsync, SERVER_WRITE_RETRY } from '@/ai/retry'
import type { Narration } from '@/workers/echo.ai'
import { narrationMetaSchema, type NarrationMeta } from '@/utils/narration'
import { muxOggOpus, type OpusPacket } from '@/utils/ogg-opus'
import { ECHO_BLUE } from './models'

const OPUS_RATE = 48_000
/** Mono speech at 64 kbps: about 0.5 MB a minute. */
const OPUS_BITRATE = 64_000
/** Frames fed to the encoder per AudioData. */
const FEED_FRAMES = OPUS_RATE
/** libopus' look-ahead at 48 kHz, when the encoder doesn't report its own. */
const DEFAULT_PRE_SKIP = 312

async function resample(samples: Float32Array, fromRate: number): Promise<Float32Array<ArrayBuffer>> {
  if (fromRate === OPUS_RATE) return new Float32Array(samples)
  const length = Math.ceil((samples.length * OPUS_RATE) / fromRate)
  const context = new OfflineAudioContext(1, Math.max(1, length), OPUS_RATE)
  const buffer = context.createBuffer(1, Math.max(1, samples.length), fromRate)
  buffer.getChannelData(0).set(samples)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  return (await context.startRendering()).getChannelData(0).slice(0, length)
}

/**
 * The narration as an `.ogg` file (Opus, mono, 64 kbps).
 *
 * @throws When this browser can't encode Opus.
 */
export async function encodeNarration(narration: Narration): Promise<Blob> {
  const config: AudioEncoderConfig = { codec: 'opus', sampleRate: OPUS_RATE, numberOfChannels: 1, bitrate: OPUS_BITRATE }
  if (typeof AudioEncoder === 'undefined' || !(await AudioEncoder.isConfigSupported(config)).supported) {
    throw new Error('This browser cannot encode Opus')
  }
  const pcm = await resample(narration.samples, narration.sampleRate)
  const packets: OpusPacket[] = []
  let preSkip = DEFAULT_PRE_SKIP
  let failure: Error | null = null
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      const description = metadata?.decoderConfig?.description
      if (description) {
        const head = ArrayBuffer.isView(description)
          ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
          : new Uint8Array(description)
        if (head.byteLength >= 12) preSkip = new DataView(head.buffer, head.byteOffset).getUint16(10, true)
      }
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      packets.push({ data, samples: Math.round(((chunk.duration ?? 20_000) * OPUS_RATE) / 1_000_000) })
    },
    error: (error) => (failure = error instanceof Error ? error : new Error(String(error))),
  })
  encoder.configure(config)
  for (let offset = 0; offset < pcm.length; offset += FEED_FRAMES) {
    const frames = pcm.subarray(offset, Math.min(offset + FEED_FRAMES, pcm.length))
    const data = new AudioData({
      format: 'f32',
      sampleRate: OPUS_RATE,
      numberOfFrames: frames.length,
      numberOfChannels: 1,
      timestamp: Math.round((offset / OPUS_RATE) * 1_000_000),
      data: frames,
    })
    encoder.encode(data)
    data.close()
  }
  await encoder.flush()
  encoder.close()
  if (failure) throw failure
  const ogg = muxOggOpus(packets, { inputSampleRate: narration.sampleRate, preSkip }, pcm.length)
  return new Blob([ogg], { type: 'audio/ogg' })
}

/** The sidecar written beside the audio. */
export function narrationMeta(narration: Narration, now = new Date()): NarrationMeta {
  return narrationMetaSchema.parse({
    version: 1,
    lang: narration.lang,
    voice: narration.voice,
    model: `${ECHO_BLUE.vectorEstimator.repo}@${ECHO_BLUE.vectorEstimator.revision}`,
    duration: narration.samples.length / narration.sampleRate,
    segments: narration.segments,
    createdAt: now.toISOString(),
  })
}

/** How saving went: kept for later, kept in this tab only (no write access), or failed. */
export type NarrationSaveOutcome = 'saved' | 'view-only' | 'failed'

class RefusedError extends Error {}

/**
 * Saves the narration: presigned PUTs from `/api/narration/:itemId`, the audio
 * first and the sidecar last, so a sidecar always has complete audio beside
 * it. Plain `fetch`, so no loader re-runs. Retried like any feature's server
 * write; a 403 isn't.
 *
 * Never throws: the narration plays in this tab whether or not it was saved.
 */
export async function saveNarration(
  itemId: string,
  narration: Narration,
  signal?: AbortSignal,
  /** The encoded audio, when the caller already has it. */
  encoded?: Blob
): Promise<NarrationSaveOutcome> {
  try {
    const audio = encoded ?? (await encodeNarration(narration))
    const meta = new Blob([JSON.stringify(narrationMeta(narration))], { type: 'application/json' })
    await retryAsync(
      async () => {
        const presign = await fetch(`/api/narration/${encodeURIComponent(itemId)}?intent=presign`, { signal })
        if (presign.status === 403) throw new RefusedError('no write access')
        if (!presign.ok) throw new Error(`narration presign answered ${presign.status}`)
        const { audioUploadUrl, metaUploadUrl } = (await presign.json()) as { audioUploadUrl: string; metaUploadUrl: string }
        // No `x-amz-acl`: Tigris would honour it and publish the narration.
        const put = (url: string, body: Blob) => fetch(url, { method: 'PUT', body, headers: { 'Content-Type': body.type }, signal })
        const audioPut = await put(audioUploadUrl, audio)
        if (!audioPut.ok) throw new Error(`narration audio upload answered ${audioPut.status}`)
        const metaPut = await put(metaUploadUrl, meta)
        if (!metaPut.ok) throw new Error(`narration sidecar upload answered ${metaPut.status}`)
      },
      { ...SERVER_WRITE_RETRY, signal, shouldRetry: (error) => !(error instanceof RefusedError) }
    )
    return 'saved'
  } catch (error) {
    if (error instanceof RefusedError) return 'view-only'
    console.warn('Narration not saved', error)
    return 'failed'
  }
}
