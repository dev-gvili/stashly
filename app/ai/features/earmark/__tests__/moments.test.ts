/**
 * Earmark's silence gate and batching, on real recordings streamed through the
 * same path the worker uses (`streamAudioWindows`, WAV needs no decoder). No
 * model runs here: embedding needs WebGPU or the ONNX WASM build in a browser.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { streamAudioWindows } from '../audio-stream'
import {
  isSilent,
  nextWindowBatch,
  SILENCE_RMS,
  type WindowBatch,
} from '../moments'
import { blobSource } from '@/utils/video-container'
import type { AudioWindow } from '@/utils/audio-pcm'

const root = join(__dirname, '..', '..', '..', '..', '..')
const fixture = (name: string) =>
  new Blob([
    readFileSync(
      join(root, 'app', 'utils', '__tests__', 'fixtures', 'audio', name)
    ),
  ])
/** The owner's clips for the E2E test (tests/e2e/earmark/clips). */
const clip = (name: string) =>
  new Blob([readFileSync(join(root, 'tests', 'e2e', 'earmark', 'clips', name))])

/** gong (0–8.67 s), 30 s of digital silence, applause (38.67–42.77 s); fixtures README. */
const GAPPED = 'gong-silence-applause-8k-u8.wav'
/** 78 s of rain, 24-bit stereo at 48 kHz. */
const RAIN = '630424__kaleidacousticsaudio__rain-heavy_from-open-window.wav'

const windowsOf = (blob: Blob) =>
  streamAudioWindows(blobSource(blob))[Symbol.asyncIterator]()

async function allWindows(blob: Blob): Promise<AudioWindow[]> {
  const out: AudioWindow[] = []
  for await (const window of streamAudioWindows(blobSource(blob)))
    out.push(window)
  return out
}

/** Every batch of a file, each from a fresh stream that skips to `nextStart`, as after a worker restart. */
async function batchesFromFreshStreams(
  blob: Blob,
  maxMoments: number
): Promise<WindowBatch[]> {
  const batches: WindowBatch[] = []
  let startAt = 0
  for (;;) {
    const iterator = windowsOf(blob)
    const batch = await nextWindowBatch(iterator, startAt, { maxMoments })
    await iterator.return?.(undefined)
    batches.push(batch)
    if (batch.done) return batches
    startAt = batch.nextStart
  }
}

describe('isSilent', () => {
  it('passes every window of real recordings', async () => {
    for (const name of [
      'applause-11k-mono-s16.wav',
      'gong-22k-stereo-s24.wav',
      'train-16k-mono-f32.wav',
    ]) {
      for (const window of await allWindows(fixture(name)))
        expect(isSilent(window.samples), name).toBe(false)
    }
  })

  it('drops the digital silence between two sounds and keeps the sounds', async () => {
    const windows = await allWindows(fixture(GAPPED))
    const silent = windows
      .filter((w) => isSilent(w.samples))
      .map((w) => w.start)
    const sound = windows
      .filter((w) => !isSilent(w.samples))
      .map((w) => w.start)
    expect(silent).toEqual([10, 15, 20, 25])
    // 0 and 5 hold the gong, 30 the start of the applause, and the tail
    // window ends on the file's last sample.
    expect(sound.slice(0, 3)).toEqual([0, 5, 30])
    expect(sound).toHaveLength(4)
    expect(sound[3]).toBeCloseTo(42.774625 - 10, 3)
  })

  it('draws the line at −60 dBFS', () => {
    const level = (rms: number) => new Float32Array(48_000).fill(rms)
    expect(isSilent(level(SILENCE_RMS * 0.99))).toBe(true)
    expect(isSilent(level(SILENCE_RMS * 1.01))).toBe(false)
    expect(isSilent(new Float32Array(0))).toBe(true)
  })
})

describe('nextWindowBatch', () => {
  it('reads a long recording in batches whose windows match one full pass', async () => {
    const full = await allWindows(clip(RAIN))
    expect(full.length).toBe(15) // 0, 5, …, 65 and the tail ending at 78.09 s

    const iterator = windowsOf(clip(RAIN))
    const batches: WindowBatch[] = []
    let startAt = 0
    for (;;) {
      const batch = await nextWindowBatch(iterator, startAt, { maxMoments: 4 })
      batches.push(batch)
      if (batch.done) break
      startAt = batch.nextStart
    }
    expect(batches.map((b) => b.windows.length)).toEqual([4, 4, 4, 3])
    const read = batches.flatMap((b) => b.windows)
    expect(read.map((w) => w.start)).toEqual(full.map((w) => w.start))
    expect(read.at(-1)!.samples).toEqual(full.at(-1)!.samples)
  })

  it('resumes on a fresh stream where the last batch stopped, embedding nothing twice', async () => {
    const full = await allWindows(clip(RAIN))
    const batches = await batchesFromFreshStreams(clip(RAIN), 6)
    const read = batches.flatMap((b) => b.windows)
    expect(read.map((w) => w.start)).toEqual(full.map((w) => w.start))
    // Same samples as the single pass: decoding again from the start is exact.
    read.forEach((w, i) => expect(w.samples).toEqual(full[i]!.samples))
  })

  it('counts silent windows and leaves them out of the batch', async () => {
    const batches = await batchesFromFreshStreams(fixture(GAPPED), 24)
    expect(batches).toHaveLength(1)
    expect(batches[0]!.done).toBe(true)
    expect(batches[0]!.silent).toBe(4)
    expect(batches[0]!.windows.map((w) => w.start).slice(0, 3)).toEqual([
      0, 5, 30,
    ])
  })

  it('ends a batch after maxScanned windows even when all were silent', async () => {
    const iterator = windowsOf(fixture(GAPPED))
    const first = await nextWindowBatch(iterator, 0, { maxMoments: 2 })
    expect(first.windows.map((w) => w.start)).toEqual([0, 5])
    const second = await nextWindowBatch(iterator, first.nextStart, {
      maxMoments: 2,
      maxScanned: 3,
    })
    expect(second).toMatchObject({ windows: [], silent: 3, done: false })
    expect(second.nextStart).toBeCloseTo(20.001, 6)
    const third = await nextWindowBatch(iterator, second.nextStart, {
      maxMoments: 2,
    })
    expect(third.silent).toBe(1)
    expect(third.windows).toHaveLength(2)
    expect(third.windows[0]!.start).toBe(30)
  })
})
