import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openAudio } from '../audio-demux'
import { AudioWindower, Resampler, downmixToMono } from '../audio-pcm'
import { blobSource } from '../video-container'
import { streamAudioWindows } from '@/ai/features/earmark/audio-stream'

// Real recordings (see fixtures/audio/README.md). The resampler is judged
// against ffmpeg's soxr at precision 28, an independent reference resampler.
const path = (name: string) => join(__dirname, 'fixtures', 'audio', name)
const fixture = (name: string) => new Blob([readFileSync(path(name))])

async function planes(
  name: string
): Promise<{ rate: number; channels: Float32Array[] }> {
  const track = await openAudio(blobSource(fixture(name)))
  if (track?.kind !== 'pcm') throw new Error(`${name} is not PCM`)
  const parts: Float32Array[][] = []
  for await (const block of track.blocks(997)) parts.push(block)
  const channels = Array.from({ length: track.numberOfChannels }, (_, c) =>
    concat(parts.map((p) => p[c]))
  )
  return { rate: track.sampleRate, channels }
}

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function snrDb(got: Float32Array, want: Float32Array, skip: number): number {
  let signal = 0
  let error = 0
  for (let i = skip; i < Math.min(got.length, want.length) - skip; i++) {
    signal += want[i] * want[i]
    error += (got[i] - want[i]) ** 2
  }
  return 10 * Math.log10(signal / error)
}

describe('downmixToMono', () => {
  it('mixes stereo as √2 × (L + R) / 2, like transformers.js load_audio', async () => {
    // horse and gong were made stereo by copying one channel, so L = R and
    // the mix must be exactly √2 × L.
    for (const name of [
      'horse-32k-stereo-s16.wav',
      'gong-22k-stereo-s24.wav',
    ]) {
      const { channels } = await planes(name)
      const mono = downmixToMono(channels)
      expect(mono.length).toBe(channels[0].length)
      for (const i of [0, 1000, 5000, channels[0].length - 1]) {
        expect(mono[i]).toBeCloseTo(Math.SQRT2 * channels[0][i], 6)
      }
    }
  })

  it('passes mono through untouched', async () => {
    const { channels } = await planes('applause-11k-mono-s16.wav')
    expect(downmixToMono(channels)).toBe(channels[0])
  })
})

describe('Resampler', () => {
  it('matches ffmpeg soxr from 11025 to 48000 Hz within 40 dB, fed in blocks', async () => {
    // The reference is soxr's output for the first 0.8 s (8820 samples) of the cow.
    const cow = (await planes('cow-11k-mono-u8.wav')).channels[0].subarray(
      0,
      8820
    )
    const want = (await planes('cow-11k-to-48k-soxr.wav')).channels[0]
    const r = new Resampler(11025, 48000)
    const parts: Float32Array[] = []
    for (let i = 0; i < cow.length; i += 1000)
      parts.push(r.push(cow.subarray(i, i + 1000)))
    parts.push(r.flush())
    const got = concat(parts)
    expect(got.length).toBe(want.length)
    expect(got.length).toBe(38400)
    // 2400 samples (50 ms) at each end, where soxr and this filter treat the
    // edges differently; measured 44.5 dB over the rest.
    expect(snrDb(got, want, 2400)).toBeGreaterThan(40)
  })

  it('gives the same samples whatever the block size', async () => {
    const applause = (await planes('applause-11k-mono-s16.wav')).channels[0]
    const run = (block: number) => {
      const r = new Resampler(11025, 48000)
      const parts: Float32Array[] = []
      for (let i = 0; i < applause.length; i += block)
        parts.push(r.push(applause.subarray(i, i + block)))
      parts.push(r.flush())
      return concat(parts)
    }
    const whole = run(applause.length)
    const small = run(331)
    expect(small.length).toBe(Math.round((applause.length * 48000) / 11025))
    expect(small.length).toBe(whole.length)
    let worst = 0
    for (let i = 0; i < whole.length; i++)
      worst = Math.max(worst, Math.abs(whole[i] - small[i]))
    expect(worst).toBeLessThan(1e-5)
  })
})

describe('AudioWindower', () => {
  it('cuts a real stream into windows that are exact slices of it, the last ending at the end', async () => {
    const applause = (await planes('applause-11k-mono-s16.wav')).channels[0]
    const r = new Resampler(11025, 48000)
    const stream = concat([r.push(applause), r.flush()]) // 4.1 s at 48 kHz
    const windower = new AudioWindower({
      sampleRate: 48000,
      windowSeconds: 1,
      hopSeconds: 0.5,
    })
    const windows = []
    for (let i = 0; i < stream.length; i += 4096)
      windows.push(...windower.push(stream.subarray(i, i + 4096)))
    windows.push(...windower.flush())

    // Full windows at 0, 0.5 … 3.0 s, then one ending exactly at the end.
    expect(windows.map((w) => w.start).slice(0, -1)).toEqual([
      0, 0.5, 1, 1.5, 2, 2.5, 3,
    ])
    const last = windows.at(-1)!
    expect(last.end).toBeCloseTo(stream.length / 48000, 9)
    for (const w of windows) {
      expect(w.samples.length).toBe(48000)
      const from = Math.round(w.start * 48000)
      expect(w.samples).toEqual(stream.subarray(from, from + 48000))
    }
  })

  it('gives audio shorter than one window as one window of its own length', async () => {
    const train = (await planes('train-16k-mono-f32.wav')).channels[0] // 1.0 s
    const windower = new AudioWindower({
      sampleRate: 16000,
      windowSeconds: 10,
      hopSeconds: 5,
    })
    expect(windower.push(train)).toEqual([])
    const [only, ...rest] = windower.flush()
    expect(rest).toEqual([])
    expect([only.start, only.end]).toEqual([0, 1])
    expect(only.samples).toEqual(train)
  })
})

describe('streamAudioWindows (PCM path, no decoder needed)', () => {
  it('turns a WAV into 48 kHz mono windows for CLAP', async () => {
    // horse: 0.8 s stereo at 32 kHz → one 0.8 s window of 38,400 samples.
    const windows = []
    for await (const w of streamAudioWindows(
      blobSource(fixture('horse-32k-stereo-s16.wav'))
    ))
      windows.push(w)
    expect(windows).toHaveLength(1)
    expect(windows[0].start).toBe(0)
    expect(windows[0].samples.length).toBe(38400)
    expect(windows[0].end).toBeCloseTo(0.8, 9)
  })

  it('refuses a file that is not audio', async () => {
    const text = new Blob([
      new TextEncoder().encode(
        'just some notes, not a sound at all\n'.repeat(40)
      ),
    ])
    const run = async () => {
      for await (const _ of streamAudioWindows(blobSource(text))) void _
    }
    await expect(run()).rejects.toThrow('Not an audio format Earmark reads')
  })
})
