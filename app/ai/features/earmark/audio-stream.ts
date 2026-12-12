/**
 * Streams an audio file as CLAP windows: 10 s of mono 48 kHz audio every 5 s,
 * read a chunk at a time from a `File` or a stored object, so a two-hour
 * recording never sits in memory whole. Runs in Earmark's worker.
 *
 * WAV is read as PCM here. MP3, FLAC, Opus and Vorbis go through WebCodecs'
 * `AudioDecoder` (browser only); a browser that can't decode the codec gets
 * an {@link UnsupportedAudioError}, never a silent empty result.
 */

import {
  openAudio,
  type AudioTrack,
  type EncodedAudioTrack,
} from '@/utils/audio-demux'
import {
  AudioWindower,
  Resampler,
  downmixToMono,
  type AudioWindow,
} from '@/utils/audio-pcm'
import type { ByteSource } from '@/utils/video-container'
import {
  EARMARK_HOP_SECONDS,
  EARMARK_SAMPLE_RATE,
  EARMARK_WINDOW_SECONDS,
} from './models'

/** The file isn't audio this reader knows, or this browser can't decode it. */
export class UnsupportedAudioError extends Error {
  constructor(
    message: string,
    readonly codec?: string
  ) {
    super(message)
    this.name = 'UnsupportedAudioError'
  }
}

/** Encoded chunks waiting in the decoder before we stop feeding it. */
const MAX_DECODE_QUEUE = 16

/** Mono blocks at the track's own rate. */
export async function* decodeToMono(
  track: AudioTrack,
  signal?: AbortSignal
): AsyncGenerator<Float32Array> {
  if (track.kind === 'pcm') {
    for await (const planes of track.blocks()) {
      signal?.throwIfAborted()
      yield downmixToMono(planes)
    }
    return
  }
  yield* decodeEncoded(track, signal)
}

async function* decodeEncoded(
  track: EncodedAudioTrack,
  signal?: AbortSignal
): AsyncGenerator<Float32Array> {
  if (typeof AudioDecoder === 'undefined') {
    throw new UnsupportedAudioError(
      'This browser has no AudioDecoder',
      track.codec
    )
  }
  const config: AudioDecoderConfig = {
    codec: track.codec,
    sampleRate: track.sampleRate,
    numberOfChannels: track.numberOfChannels,
    ...(track.description ? { description: track.description } : {}),
  }
  const support = await AudioDecoder.isConfigSupported(config)
  if (!support.supported) {
    throw new UnsupportedAudioError(
      `This browser can't decode ${track.codec}`,
      track.codec
    )
  }

  // Decoded blocks wait here until the consumer takes them.
  const ready: Float32Array[] = []
  let failure: unknown = null
  let wake: (() => void) | null = null
  const notify = () => {
    wake?.()
    wake = null
  }
  const decoder = new AudioDecoder({
    output: (data) => {
      try {
        const planes: Float32Array[] = []
        for (let c = 0; c < data.numberOfChannels; c++) {
          const plane = new Float32Array(data.numberOfFrames)
          data.copyTo(plane, { planeIndex: c, format: 'f32-planar' })
          planes.push(plane)
        }
        ready.push(downmixToMono(planes))
      } finally {
        data.close()
      }
      notify()
    },
    error: (e) => {
      failure = e
      notify()
    },
  })
  decoder.addEventListener('dequeue', notify)
  const waitForChange = () => new Promise<void>((resolve) => (wake = resolve))

  try {
    decoder.configure(config)
    for await (const packet of track.packets()) {
      signal?.throwIfAborted()
      if (failure) throw failure
      decoder.decode(
        new EncodedAudioChunk({
          type: 'key',
          timestamp: packet.timestamp,
          ...(packet.duration !== undefined
            ? { duration: packet.duration }
            : {}),
          data: packet.data,
        })
      )
      while (ready.length) yield ready.shift()!
      while (decoder.decodeQueueSize > MAX_DECODE_QUEUE && !failure)
        await waitForChange()
    }
    await decoder.flush()
    if (failure) throw failure
    while (ready.length) yield ready.shift()!
  } finally {
    if (decoder.state !== 'closed') decoder.close()
  }
}

/**
 * The file's CLAP windows, in order. Null-free: throws
 * {@link UnsupportedAudioError} for a file it can't read.
 *
 * @example
 * for await (const w of streamAudioWindows(blobSource(file))) embed(w.samples)
 */
export async function* streamAudioWindows(
  source: ByteSource,
  options: { signal?: AbortSignal } = {}
): AsyncGenerator<AudioWindow> {
  const track = await openAudio(source)
  if (!track)
    throw new UnsupportedAudioError('Not an audio format Earmark reads')
  const resampler =
    track.sampleRate === EARMARK_SAMPLE_RATE
      ? null
      : new Resampler(track.sampleRate, EARMARK_SAMPLE_RATE)
  const windower = new AudioWindower({
    sampleRate: EARMARK_SAMPLE_RATE,
    windowSeconds: EARMARK_WINDOW_SECONDS,
    hopSeconds: EARMARK_HOP_SECONDS,
  })
  for await (const block of decodeToMono(track, options.signal)) {
    yield* windower.push(resampler ? resampler.push(block) : block)
  }
  if (resampler) yield* windower.push(resampler.flush())
  yield* windower.flush()
}
