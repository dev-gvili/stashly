/**
 * Which of a file's windows Earmark embeds, a batch at a time. Pure: it reads
 * windows from `streamAudioWindows` and never touches a model, so the worker
 * and the tests share it.
 *
 * A batch is what one AI-queue job embeds. Between batches the queue may give
 * the GPU to a search query or end Earmark's worker to make room, so a batch
 * says where the next one starts (`nextStart`), and a fresh stream can pick up
 * there by skipping the windows before it.
 */
import type { AudioWindow } from '@/utils/audio-pcm'

/**
 * Below this root-mean-square level (−60 dBFS) a window is treated as
 * silence and not embedded: a 16-bit recording's quietest room tone sits
 * above it, digital silence and fade-out tails below it. Silence matches
 * every quiet-sounding query equally, so storing it only adds noise.
 */
export const SILENCE_RMS = 10 ** (-60 / 20)

/** Windows embedded per AI-queue job: about two minutes of sound. */
export const MOMENTS_PER_BATCH = 24

/**
 * Windows read per batch at most, silent ones included, so a long silent
 * stretch still ends its job and lets other AI work through.
 */
export const WINDOWS_SCANNED_PER_BATCH = MOMENTS_PER_BATCH * 8

/** True when the window's level is below {@link SILENCE_RMS}. */
export function isSilent(samples: Float32Array): boolean {
  if (samples.length === 0) return true
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!
  return Math.sqrt(sum / samples.length) < SILENCE_RMS
}

export interface WindowBatch {
  /** The windows to embed, in order. */
  windows: AudioWindow[]
  /** Windows read and left out as silence. */
  silent: number
  /** The stream has no more windows. */
  done: boolean
  /** Where the next batch starts, in seconds: just past the last window read. */
  nextStart: number
}

/**
 * Reads the next batch from `windows`: windows that start before `startAt`
 * are skipped (a resumed stream), silent ones are counted and dropped, and
 * reading stops at `maxMoments` sound windows or `maxScanned` windows read.
 *
 * @example
 * const stream = streamAudioWindows(blobSource(file))[Symbol.asyncIterator]()
 * let batch = await nextWindowBatch(stream, 0)
 * while (!batch.done) batch = await nextWindowBatch(stream, batch.nextStart)
 */
export async function nextWindowBatch(
  windows: AsyncIterator<AudioWindow>,
  startAt: number,
  {
    maxMoments = MOMENTS_PER_BATCH,
    maxScanned = WINDOWS_SCANNED_PER_BATCH,
  } = {}
): Promise<WindowBatch> {
  const batch: WindowBatch = {
    windows: [],
    silent: 0,
    done: false,
    nextStart: startAt,
  }
  let scanned = 0
  while (batch.windows.length < maxMoments && scanned < maxScanned) {
    const next = await windows.next()
    if (next.done) {
      batch.done = true
      break
    }
    const window = next.value
    if (window.start < startAt) continue
    scanned++
    // Window starts only grow, so anything just past this one is the next.
    batch.nextStart = window.start + 1e-3
    if (isSilent(window.samples)) batch.silent++
    else batch.windows.push(window)
  }
  return batch
}
