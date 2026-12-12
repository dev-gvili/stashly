import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openAudio, type AudioTrack } from '../audio-demux'
import { blobSource, type ByteSource } from '../video-container'

// Real recordings from LibreOffice's sound gallery (MPL-2.0), encoded by
// ffmpeg's own encoders (libmp3lame, libopus, libvorbis, flac): see
// fixtures/audio/README.md. Every expected value below is what ffprobe 7
// reported for the same file (`-show_packets`), or for WAV what ffmpeg
// decoded to `f32le`; none is computed by the code under test.
const fixture = (name: string): Blob =>
  new Blob([readFileSync(join(__dirname, 'fixtures', 'audio', name))])

async function open(name: string): Promise<AudioTrack> {
  const track = await openAudio(blobSource(fixture(name)))
  if (!track) throw new Error(`${name} did not open`)
  return track
}

interface PacketSummary {
  count: number
  bytes: number
  firstBytes: number
  lastBytes: number
  firstTimestamp: number
  lastTimestamp: number
}

async function summarise(track: AudioTrack): Promise<PacketSummary> {
  if (track.kind !== 'encoded') throw new Error('expected an encoded track')
  const s = {
    count: 0,
    bytes: 0,
    firstBytes: 0,
    lastBytes: 0,
    firstTimestamp: 0,
    lastTimestamp: 0,
  }
  for await (const p of track.packets()) {
    if (s.count === 0) {
      s.firstBytes = p.data.length
      s.firstTimestamp = p.timestamp
    }
    s.count++
    s.bytes += p.data.length
    s.lastBytes = p.data.length
    s.lastTimestamp = p.timestamp
  }
  return s
}

describe('openAudio: compressed formats against ffprobe', () => {
  const cases = [
    // file, codec, rate, channels, packets, bytes, first/last packet bytes, first/last pts (µs)
    [
      'gong-44k-stereo-cbr.mp3',
      'mp3',
      44100,
      2,
      334,
      104699,
      313,
      314,
      0,
      8698776,
    ],
    [
      'applause-22k-mono-vbr.mp3',
      'mp3',
      22050,
      1,
      159,
      22726,
      365,
      130,
      0,
      4127347,
    ],
    [
      'applause-11k-mono.flac',
      'flac',
      11025,
      1,
      40,
      76484,
      1903,
      424,
      0,
      4075102,
    ],
    [
      'glasses-44k-stereo.oga',
      'flac',
      44100,
      2,
      16,
      44872,
      3681,
      1690,
      0,
      1567347,
    ],
    ['gong-stereo.opus', 'opus', 48000, 2, 434, 44763, 195, 88, -6500, 8653500],
  ] as const

  for (const [
    file,
    codec,
    rate,
    channels,
    count,
    bytes,
    firstBytes,
    lastBytes,
    first,
    last,
  ] of cases) {
    it(`${file}: every packet, in order, with ffprobe's sizes and times`, async () => {
      const track = await open(file)
      expect(track).toMatchObject({
        kind: 'encoded',
        codec,
        sampleRate: rate,
        numberOfChannels: channels,
      })
      expect(await summarise(track)).toEqual({
        count,
        bytes,
        firstBytes,
        lastBytes,
        firstTimestamp: first,
        lastTimestamp: last,
      })
    })
  }

  it('Vorbis: every packet with ffprobe sizes (times are page-level, not per packet)', async () => {
    const track = await open('train-22k-mono.ogg')
    expect(track).toMatchObject({
      kind: 'encoded',
      codec: 'vorbis',
      sampleRate: 22050,
      numberOfChannels: 1,
    })
    const s = await summarise(track)
    expect([s.count, s.bytes, s.firstBytes, s.lastBytes]).toEqual([
      114, 10135, 63, 66,
    ])
  })

  it('skips the MP3 Xing/Info frame and reads the duration from it', async () => {
    // ffprobe: 334 audio frames, format duration 8.724898 s (= 334 × 1152 / 44100).
    const track = await open('gong-44k-stereo-cbr.mp3')
    expect(track.duration).toBeCloseTo(8.724898, 5)
    expect((await open('applause-22k-mono-vbr.mp3')).duration).toBeCloseTo(
      4.153469,
      5
    )
  })

  it('gives FLAC durations from STREAMINFO, or from the last Ogg granule when it says 0', async () => {
    expect((await open('applause-11k-mono.flac')).duration).toBeCloseTo(
      4.101043,
      5
    )
    expect((await open('glasses-44k-stereo.oga')).duration).toBeCloseTo(
      1.642902,
      5
    )
  })

  it('gives Opus its playable duration: last granule less the pre-skip', async () => {
    // ffprobe's 8.679917 s counts the 312 pre-skip samples (6.5 ms) RFC 7845 drops.
    expect((await open('gong-stereo.opus')).duration).toBeCloseTo(
      8.679917 - 312 / 48000,
      5
    )
    expect((await open('train-22k-mono.ogg')).duration).toBeCloseTo(2.570159, 5)
  })

  it('builds the WebCodecs descriptions each codec needs', async () => {
    const flac = await open('applause-11k-mono.flac')
    const oggFlac = await open('glasses-44k-stereo.oga')
    const opus = await open('gong-stereo.opus')
    const vorbis = await open('train-22k-mono.ogg')
    const mp3 = await open('gong-44k-stereo-cbr.mp3')
    if (
      flac.kind !== 'encoded' ||
      oggFlac.kind !== 'encoded' ||
      opus.kind !== 'encoded' ||
      vorbis.kind !== 'encoded' ||
      mp3.kind !== 'encoded'
    ) {
      throw new Error('expected encoded tracks')
    }
    // FLAC: "fLaC" and a STREAMINFO block flagged last (0x80, length 34).
    for (const t of [flac, oggFlac]) {
      expect([...t.description!.subarray(0, 8)]).toEqual([
        0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34,
      ])
      expect(t.description!.length).toBe(42)
    }
    // Opus: the 19-byte OpusHead packet itself (stereo, pre-skip 312).
    expect(new TextDecoder().decode(opus.description!.subarray(0, 8))).toBe(
      'OpusHead'
    )
    expect(opus.description!.length).toBe(19)
    expect(opus.description![9]).toBe(2)
    expect(opus.description![10] | (opus.description![11] << 8)).toBe(312)
    // Vorbis: Xiph lacing of three headers (type bytes 1, 3, 5).
    const d = vorbis.description!
    expect(d[0]).toBe(2)
    let at = 1
    const sizes: number[] = []
    for (let i = 0; i < 2; i++) {
      let n = 0
      while (d[at] === 255) n += d[at++]
      sizes.push(n + d[at++])
    }
    expect([d[at], d[at + sizes[0]], d[at + sizes[0] + sizes[1]]]).toEqual([
      1, 3, 5,
    ])
    expect(mp3.description).toBeUndefined()
  })
})

describe('openAudio: WAV as PCM, against ffmpeg', () => {
  const cases = [
    // file, rate, channels, frames, energy per channel, sample 1000 per channel
    [
      'applause-11k-mono-s16.wav',
      11025,
      1,
      45214,
      [1001.1505176955834],
      [0.101776123046875],
    ],
    ['cow-11k-mono-u8.wav', 11025, 1, 18751, [957.8277587890625], [-0.1640625]],
    [
      'train-16k-mono-f32.wav',
      16000,
      1,
      16000,
      [1342.2223410683612],
      [0.09358959645032883],
    ],
    [
      'horse-32k-stereo-s16.wav',
      32000,
      2,
      25600,
      [978.2887719003484, 978.2887719003484],
      [-0.032379150390625, -0.032379150390625],
    ],
    [
      'gong-22k-stereo-s24.wav',
      22050,
      2,
      22050,
      [2278.763044783669, 2278.763044783669],
      [0.4087529182434082, 0.4087529182434082],
    ],
  ] as const

  for (const [file, rate, channels, frames, energy, at1000] of cases) {
    it(`${file}: the same samples ffmpeg decodes`, async () => {
      const track = await open(file)
      if (track.kind !== 'pcm') throw new Error('expected PCM')
      expect([track.sampleRate, track.numberOfChannels]).toEqual([
        rate,
        channels,
      ])
      expect(track.duration).toBeCloseTo(frames / rate, 9)
      let count = 0
      const sums = new Array<number>(channels).fill(0)
      const sample = new Array<number>(channels).fill(NaN)
      // An odd block size, so blocks never line up with the reader's chunks.
      for await (const planes of track.blocks(997)) {
        planes.forEach((plane, c) => {
          for (let i = 0; i < plane.length; i++) sums[c] += plane[i] * plane[i]
          if (count <= 1000 && count + plane.length > 1000)
            sample[c] = plane[1000 - count]
        })
        count += planes[0].length
      }
      expect(count).toBe(frames)
      sums.forEach((s, c) => expect(s).toBeCloseTo(energy[c], 6))
      expect(sample).toEqual([...at1000])
    })
  }
})

describe('openAudio: reads in chunks, not whole files', () => {
  it('asks the source for bounded ranges only', async () => {
    const blob = fixture('gong-44k-stereo-cbr.mp3')
    const reads: number[] = []
    const inner = blobSource(blob)
    const source: ByteSource = {
      size: inner.size,
      read: (start, end) => {
        reads.push(end - start)
        return inner.read(start, end)
      },
    }
    const track = await openAudio(source)
    if (track?.kind !== 'encoded') throw new Error('expected MP3')
    let n = 0
    for await (const _ of track.packets()) n++
    expect(n).toBe(334)
    expect(Math.max(...reads)).toBeLessThanOrEqual(256 * 1024)
  })

  it('returns null for a file that is not audio', async () => {
    const pdf = new Blob([
      new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n'),
    ])
    expect(await openAudio(blobSource(pdf))).toBeNull()
  })
})
