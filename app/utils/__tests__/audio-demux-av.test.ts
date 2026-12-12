import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openAudio, type EncodedAudioTrack } from '../audio-demux'
import { unlace } from '../audio-demux-mkv'
import { blobSource } from '../video-container'

// The sound tracks of real video and audio files: LibreOffice gallery sounds
// muxed by ffmpeg 7 (commands in fixtures/audio/README.md); the video in the
// .mp4/.mov/.mkv/.webm files is a 64×36 test pattern. Every expected value is
// what ffprobe reported for the same file, never computed by the code under
// test.
const bytes = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', 'audio', name))

async function open(data: Uint8Array<ArrayBuffer>): Promise<EncodedAudioTrack> {
  const track = await openAudio(blobSource(new Blob([data])))
  if (track?.kind !== 'encoded') throw new Error('expected an encoded track')
  return track
}

async function packets(track: EncodedAudioTrack) {
  const out: { size: number; timestamp: number }[] = []
  let total = 0
  for await (const p of track.packets()) {
    out.push({ size: p.data.length, timestamp: p.timestamp })
    total += p.data.length
  }
  return {
    count: out.length,
    total,
    first: out[0],
    last: out[out.length - 1],
    all: out,
  }
}

const hex = (b?: Uint8Array) => (b ? Buffer.from(b).toString('hex') : undefined)

describe('openAudio: the sound track of MP4, MOV and Matroska files, against ffprobe', () => {
  const cases = [
    // file, container, codec, rate, channels, packets, bytes, first/last packet bytes,
    // first/last timestamp in µs (ffprobe pts_time; Matroska rounds to the ms)
    [
      'gong-h264-aac.mp4',
      'mp4',
      'mp4a.40.2',
      44100,
      2,
      375,
      52168,
      121,
      126,
      -23220,
      8661043,
    ],
    [
      'applause-h264-aac-moov-end.mov',
      'mp4',
      'mp4a.40.2',
      11025,
      1,
      46,
      15983,
      487,
      5,
      -92880,
      4086712,
    ],
    [
      'train-h264-aac-fragmented.mp4',
      'mp4',
      'mp4a.40.2',
      11025,
      1,
      29,
      9810,
      500,
      351,
      0,
      2600635,
    ],
    [
      'gong-opus.mp4',
      'mp4',
      'opus',
      48000,
      1,
      434,
      33059,
      130,
      65,
      -6500,
      8653500,
    ],
    [
      'glasses-flac.mp4',
      'mp4',
      'flac',
      11025,
      1,
      16,
      30142,
      2245,
      1172,
      0,
      1567347,
    ],
    [
      'applause-mp3.mp4',
      'mp4',
      'mp3',
      22050,
      1,
      159,
      16614,
      104,
      105,
      -50113,
      4077234,
    ],
    [
      'horse-alac.m4a',
      'mp4',
      'alac',
      11025,
      1,
      6,
      36333,
      7172,
      570,
      0,
      1857596,
    ],
    [
      'gong-vp8-opus.webm',
      'webm',
      'opus',
      48000,
      1,
      434,
      33059,
      130,
      65,
      -7000,
      8654000,
    ],
    [
      'train-opus-live.webm',
      'webm',
      'opus',
      48000,
      1,
      129,
      8247,
      105,
      67,
      -7000,
      2554000,
    ],
    [
      'applause-h264-aac.mkv',
      'matroska',
      'mp4a.40.2',
      11025,
      1,
      46,
      15983,
      487,
      5,
      -93000,
      4087000,
    ],
    [
      'glasses-flac.mka',
      'matroska',
      'flac',
      11025,
      1,
      16,
      30142,
      2245,
      1172,
      0,
      1567000,
    ],
    [
      'cow-mp3.mka',
      'matroska',
      'mp3',
      11025,
      1,
      35,
      7314,
      208,
      209,
      -100000,
      1676000,
    ],
    [
      'train-vorbis.mka',
      'matroska',
      'vorbis',
      11025,
      1,
      112,
      10041,
      79,
      79,
      0,
      2577000,
    ],
  ] as const

  for (const [
    file,
    container,
    codec,
    rate,
    channels,
    count,
    total,
    firstSize,
    lastSize,
    firstTime,
    lastTime,
  ] of cases) {
    it(`${file}: every audio packet, none of the video`, async () => {
      const track = await open(bytes(file))
      expect(track).toMatchObject({
        container,
        codec,
        sampleRate: rate,
        numberOfChannels: channels,
      })
      const p = await packets(track)
      expect([p.count, p.total, p.first.size, p.last.size]).toEqual([
        count,
        total,
        firstSize,
        lastSize,
      ])
      // Matroska stores times in ms, so ffprobe's are rounded there.
      const tolerance = container === 'mp4' ? 1 : 500
      expect(Math.abs(p.first.timestamp - firstTime)).toBeLessThanOrEqual(
        tolerance
      )
      expect(Math.abs(p.last.timestamp - lastTime)).toBeLessThanOrEqual(
        tolerance
      )
      for (let i = 1; i < p.all.length; i++) {
        expect(p.all[i].timestamp).toBeGreaterThanOrEqual(
          p.all[i - 1].timestamp
        )
      }
    })
  }

  it('hands WebCodecs the same codec setup ffmpeg stores (extradata)', async () => {
    // AudioSpecificConfig, from ffprobe -show_data.
    expect(hex((await open(bytes('gong-h264-aac.mp4'))).description)).toBe(
      '121056e500'
    )
    for (const f of [
      'applause-h264-aac-moov-end.mov',
      'train-h264-aac-fragmented.mp4',
      'applause-h264-aac.mkv',
    ]) {
      expect(hex((await open(bytes(f))).description)).toBe('150856e500')
    }
    // OpusHead: rebuilt from MP4's big-endian dOps, as stored in WebM.
    const opusHead = '4f707573486561640101380' + '1e02e0000000000'
    for (const f of [
      'gong-opus.mp4',
      'gong-vp8-opus.webm',
      'train-opus-live.webm',
    ]) {
      expect(hex((await open(bytes(f))).description)).toBe(opusHead)
    }
    // FLAC: "fLaC", a last-block STREAMINFO header, then ffmpeg's 34 bytes.
    const streamInfo =
      '04800480000494' +
      '0008c502b110f0000046c1b4bc9fda3bc9ed61e39dc737c8b39f70'
    for (const f of ['glasses-flac.mp4', 'glasses-flac.mka']) {
      expect(hex((await open(bytes(f))).description)).toBe(
        '664c614380000022' + streamInfo
      )
    }
    // Vorbis: Matroska's CodecPrivate is already WebCodecs' Xiph-laced form.
    expect(
      hex((await open(bytes('train-vorbis.mka'))).description)?.slice(0, 20)
    ).toBe('021e5d01766f72626973')
    // MP3 needs none.
    expect((await open(bytes('applause-mp3.mp4'))).description).toBeUndefined()
    expect((await open(bytes('cow-mp3.mka'))).description).toBeUndefined()
  })

  it('gives the playable duration, without priming, or null when the file has none', async () => {
    // ffprobe stream durations.
    expect((await open(bytes('gong-h264-aac.mp4'))).duration).toBeCloseTo(
      8.672993,
      3
    )
    expect(
      (await open(bytes('applause-h264-aac-moov-end.mov'))).duration
    ).toBeCloseTo(4.101043, 4)
    expect((await open(bytes('applause-mp3.mp4'))).duration).toBeCloseTo(
      4.100998,
      4
    )
    expect((await open(bytes('gong-opus.mp4'))).duration).toBeCloseTo(8.673, 3)
    expect((await open(bytes('glasses-flac.mp4'))).duration).toBeCloseTo(
      1.642902,
      5
    )
    expect((await open(bytes('applause-h264-aac.mkv'))).duration).toBeCloseTo(
      4.194,
      3
    )
    expect((await open(bytes('gong-vp8-opus.webm'))).duration).toBeCloseTo(
      8.681,
      3
    )
    // A live WebM (as MediaRecorder writes) and an empty_moov fragmented MP4
    // carry no duration in their headers.
    expect((await open(bytes('train-opus-live.webm'))).duration).toBeNull()
    expect(
      (await open(bytes('train-h264-aac-fragmented.mp4'))).duration
    ).toBeNull()
  })

  it('reads clusters of unknown size, as a browser MediaRecorder writes them', async () => {
    // Same file with every Cluster's size rewritten as EBML's "unknown"
    // marker, at the same length, so nothing else moves.
    const original = bytes('train-opus-live.webm')
    const live = new Uint8Array(original)
    let patched = 0
    for (let i = 0; i + 5 < live.length; i++) {
      if (
        live[i] !== 0x1f ||
        live[i + 1] !== 0x43 ||
        live[i + 2] !== 0xb6 ||
        live[i + 3] !== 0x75
      )
        continue
      let length = 1
      while (length <= 8 && !(live[i + 4] & (0x80 >> (length - 1)))) length++
      let size = live[i + 4] & ((0x80 >> (length - 1)) - 1)
      for (let k = 1; k < length; k++) size = size * 256 + live[i + 4 + k]
      const end = i + 4 + length + size
      const nextIsCluster =
        end === live.length || (live[end] === 0x1f && live[end + 1] === 0x43)
      if (!nextIsCluster) continue
      live[i + 4] = (0x80 >> (length - 1)) | ((0x80 >> (length - 1)) - 1)
      for (let k = 1; k < length; k++) live[i + 4 + k] = 0xff
      patched++
    }
    expect(patched).toBeGreaterThan(1)
    const a = await packets(await open(original))
    const b = await packets(await open(live))
    expect(b.all).toEqual(a.all)
  })

  it('fetches only the audio samples, never the video between them', async () => {
    const data = bytes('gong-h264-aac.mp4')
    const inner = blobSource(new Blob([data]))
    let fetched = 0
    const track = await openAudio({
      size: inner.size,
      read: (s, e) => {
        fetched += e - s
        return inner.read(s, e)
      },
    })
    if (track?.kind !== 'encoded') throw new Error('expected AAC')
    // Opening sniffs the start of the file and reads moov; count from here.
    fetched = 0
    let audio = 0
    for await (const p of track.packets()) audio += p.data.length
    // ffprobe: 52,168 bytes of AAC; the rest of the 61,107-byte mdat is video.
    expect(audio).toBe(52168)
    expect(fetched).toBe(audio)
  })
})

describe('unlace: Matroska lacing, on real Opus packets', () => {
  async function opusPackets(n: number, sameSize = false) {
    const out: Uint8Array[] = []
    for await (const p of (await open(bytes('gong-opus.mp4'))).packets()) {
      if (!sameSize || p.data.length === 73) out.push(p.data)
      if (out.length === n) break
    }
    return out
  }
  // A block header: track 1 (0x81), time 0, then the flags byte.
  const block = (flags: number, ...parts: (Uint8Array | number[])[]) =>
    Uint8Array.from([0x81, 0, 0, flags, ...parts.flatMap((p) => [...p])])

  it('Xiph lacing', async () => {
    const frames = await opusPackets(3)
    const xiph = (n: number) => [
      ...Array(Math.floor(n / 255)).fill(255),
      n % 255,
    ]
    const laced = block(
      0x02,
      [2],
      xiph(frames[0].length),
      xiph(frames[1].length),
      ...frames
    )
    expect(unlace(laced, 4)).toEqual(frames)
  })

  it('EBML lacing', async () => {
    const frames = await opusPackets(3)
    const vint2 = (v: number) => [0x40 | (v >> 8), v & 0xff]
    const diff = frames[1].length - frames[0].length + 0x1fff // signed, 2-byte bias
    const laced = block(
      0x06,
      [2],
      vint2(frames[0].length),
      vint2(diff),
      ...frames
    )
    expect(unlace(laced, 4)).toEqual(frames)
  })

  it('fixed-size lacing', async () => {
    const frames = await opusPackets(3, true)
    expect(frames.map((f) => f.length)).toEqual([73, 73, 73])
    expect(unlace(block(0x04, [2], ...frames), 4)).toEqual(frames)
  })

  it('no lacing: the whole payload is one frame', async () => {
    const [frame] = await opusPackets(1)
    expect(unlace(block(0x00, frame), 4)).toEqual([frame])
  })
})
