import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { openAudio, type AudioTrack } from '@/utils/audio-demux'
import { blobSource } from '@/utils/video-container'
import { startAt } from '../start-at'

/** Real recordings: the speech clips of the e2e test and the demuxer's own. */
const open = async (file: string): Promise<AudioTrack> => {
  const bytes = readFileSync(path.join(process.cwd(), file))
  const track = await openAudio(blobSource(new Blob([bytes])))
  if (!track) throw new Error(`${file} did not open`)
  return track
}
const FIXTURES = 'app/utils/__tests__/fixtures/audio'
const HEBREW = 'tests/e2e/transcribe/clips/he.ogg'

/** Every packet's time in seconds, or for WAV the whole first channel. */
async function read(track: AudioTrack) {
  const times: number[] = []
  const samples: number[] = []
  if (track.kind === 'pcm')
    for await (const planes of track.blocks()) samples.push(...planes[0]!)
  else
    for await (const { timestamp } of track.packets())
      times.push(timestamp / 1e6)
  return { times, samples }
}

describe('startAt', () => {
  it('hands the track itself over for a recording read from its start', async () => {
    const track = await open(HEBREW)
    expect(startAt(track, 0).track).toBe(track)
  })

  it('skips the packets before the point, but for a short run-up', async () => {
    const all = (await read(await open(HEBREW))).times
    const { track, begins } = startAt(await open(HEBREW), 31.27)
    const { times } = await read(track)
    expect(times).toEqual(all.slice(-times.length))
    expect(begins()).toBe(times[0])
    expect(times[0]).toBeGreaterThanOrEqual(30.77)
    expect(times[0]).toBeLessThan(30.8)
    expect(times.length).toBeGreaterThan(1_500)
  })

  it('drops the blocks before the point of uncompressed sound', async () => {
    const wav = `${FIXTURES}/train-16k-mono-f32.wav`
    const all = (await read(await open(wav))).samples
    const whole = await open(wav)
    if (whole.kind !== 'pcm') throw new Error('expected uncompressed sound')
    const middle = all.length / whole.sampleRate / 2
    const { track, begins } = startAt(whole, middle)
    const { samples } = await read(track)
    expect(samples).toEqual(all.slice(-samples.length))
    expect(begins()).toBeCloseTo(
      (all.length - samples.length) / whole.sampleRate,
      6
    )
    expect(begins()).toBeLessThanOrEqual(middle)
  })

  it('gives nothing past the end', async () => {
    const { track } = startAt(await open(HEBREW), 10_000)
    expect((await read(track)).times).toEqual([])
  })
})
