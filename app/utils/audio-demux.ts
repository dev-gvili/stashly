/**
 * Opens an audio file for streaming: finds the container, reads its header and
 * hands out the encoded packets one at a time, without ever holding the whole
 * file. WAV, MP3, FLAC, Ogg (Opus, Vorbis, FLAC) and the sound track of MP4/MOV and
 * Matroska/WebM (audio-demux-mp4.ts, audio-demux-mkv.ts), from bytes alone, so it
 * runs anywhere (worker, Node tests) and never decodes a compressed frame.
 *
 * WAV comes out as PCM. Every other format comes out as packets plus the
 * `AudioDecoderConfig` WebCodecs needs (`codec`, `sampleRate`,
 * `numberOfChannels`, `description`), so a browser's `AudioDecoder` decodes
 * them. Timestamps are in microseconds, as `EncodedAudioChunk` takes them.
 *
 * Nothing here guesses: a duration the header doesn't give is null.
 */

import { isMatroska, type ByteSource } from '@/utils/video-container'
import { oggCrc } from '@/utils/ogg-opus'
import { openMatroskaAudio } from '@/utils/audio-demux-mkv'
import { isMp4, openMp4Audio } from '@/utils/audio-demux-mp4'

// ── What comes out ─────────────────────────────────────────────────────────

/** One encoded packet. Times in microseconds. */
export interface AudioPacket {
  data: Uint8Array<ArrayBuffer>
  timestamp: number
  /** Known for MP3, FLAC and Opus; Vorbis needs its setup header to know. */
  duration?: number
}

/** A compressed track: packets for WebCodecs' `AudioDecoder`. */
export interface EncodedAudioTrack {
  kind: 'encoded'
  container: 'mp3' | 'flac' | 'ogg' | 'mp4' | 'matroska' | 'webm'
  /**
   * The WebCodecs codec string: `mp3`, `flac`, `opus`, `vorbis` or
   * `mp4a.40.N` for AAC. A codec WebCodecs has no string for (ALAC, PCM in a
   * video file) keeps its container name, so the decoder can name it.
   */
  codec: string
  sampleRate: number
  numberOfChannels: number
  /** `AudioDecoderConfig.description`, where the codec needs one. */
  description?: Uint8Array<ArrayBuffer>
  /** Seconds, when the header says; null otherwise. */
  duration: number | null
  packets(): AsyncGenerator<AudioPacket>
}

/** An uncompressed track: planar float samples, -1 to 1. */
export interface PcmAudioTrack {
  kind: 'pcm'
  container: 'wav'
  sampleRate: number
  numberOfChannels: number
  duration: number | null
  /** One `Float32Array` per channel, at most `frames` long each. */
  blocks(frames?: number): AsyncGenerator<Float32Array<ArrayBuffer>[]>
}

export type AudioTrack = EncodedAudioTrack | PcmAudioTrack

/** Bytes fetched per read: a ranged request each time for a stored object. */
const READ_CHUNK = 256 * 1024

// ── A reader over a ByteSource ─────────────────────────────────────────────

/**
 * Sequential reads over a {@link ByteSource}, one {@link READ_CHUNK} at a
 * time. `need(n)` makes `n` bytes from `pos` readable; the rest is sync.
 */
export class ByteReader {
  pos = 0
  private buf: Uint8Array = new Uint8Array(0)
  private bufStart = 0

  constructor(
    readonly source: ByteSource,
    private readonly chunk = READ_CHUNK
  ) {}

  get size(): number {
    return this.source.size
  }

  /** True when `n` bytes from `pos` are buffered; false past the end. */
  async need(n: number): Promise<boolean> {
    if (this.pos + n > this.source.size) return false
    const end = this.bufStart + this.buf.length
    if (this.pos >= this.bufStart && this.pos + n <= end) return true
    const readEnd = Math.min(
      this.source.size,
      this.pos + Math.max(n, this.chunk)
    )
    this.buf = await this.source.read(this.pos, readEnd)
    this.bufStart = this.pos
    return this.buf.length >= n
  }

  /** The buffered bytes `[pos + offset, pos + offset + n)`, not copied. */
  peek(n: number, offset = 0): Uint8Array {
    const start = this.pos - this.bufStart + offset
    return this.buf.subarray(start, start + n)
  }

  /** A copy of the next `n` bytes; advances. Call `need(n)` first. */
  take(n: number): Uint8Array<ArrayBuffer> {
    const out = this.peek(n).slice()
    this.pos += n
    return out
  }

  /** How many bytes from `pos` are buffered now. */
  get buffered(): number {
    return this.bufStart + this.buf.length - this.pos
  }
}

const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32le = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const u32be = (b: Uint8Array, o: number) =>
  ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const ascii = (b: Uint8Array, o: number, n: number) =>
  String.fromCharCode(...b.subarray(o, o + n))

// ── WAV ────────────────────────────────────────────────────────────────────

/** The `fmt ` codes we read: integer PCM and IEEE float. */
const WAVE_PCM = 1
const WAVE_FLOAT = 3
const WAVE_EXTENSIBLE = 0xfffe

interface WavFormat {
  float: boolean
  bits: number
  channels: number
  sampleRate: number
  blockAlign: number
}

async function openWav(r: ByteReader): Promise<PcmAudioTrack | null> {
  r.pos = 12
  let fmt: WavFormat | null = null
  while (await r.need(8)) {
    const head = r.peek(8)
    const id = ascii(head, 0, 4)
    let size = u32le(head, 4)
    r.pos += 8
    if (id === 'fmt ') {
      if (!(await r.need(Math.min(size, 40)))) return null
      const b = r.peek(Math.min(size, 40))
      let tag = u16le(b, 0)
      // WAVE_FORMAT_EXTENSIBLE carries the real format in its GUID's first two bytes.
      if (tag === WAVE_EXTENSIBLE && size >= 40) tag = u16le(b, 24)
      const bits = u16le(b, 14)
      const float = tag === WAVE_FLOAT
      if (tag !== WAVE_PCM && !float) return null
      if (float ? bits !== 32 && bits !== 64 : ![8, 16, 24, 32].includes(bits))
        return null
      fmt = {
        float,
        bits,
        channels: u16le(b, 2),
        sampleRate: u32le(b, 4),
        blockAlign: u16le(b, 12),
      }
      if (
        !fmt.channels ||
        !fmt.sampleRate ||
        fmt.blockAlign !== (fmt.channels * bits) / 8
      ) {
        return null
      }
    } else if (id === 'data') {
      if (!fmt) return null
      // 0 and 0xFFFFFFFF are written by recorders that stream: read to the end.
      const available = r.size - r.pos
      if (size === 0 || size === 0xffffffff || size > available)
        size = available
      return wavTrack(r, fmt, r.pos, size - (size % fmt.blockAlign))
    }
    r.pos += size + (size & 1)
  }
  return null
}

function wavTrack(
  r: ByteReader,
  fmt: WavFormat,
  start: number,
  bytes: number
): PcmAudioTrack {
  const totalFrames = bytes / fmt.blockAlign
  return {
    kind: 'pcm',
    container: 'wav',
    sampleRate: fmt.sampleRate,
    numberOfChannels: fmt.channels,
    duration: totalFrames / fmt.sampleRate,
    async *blocks(frames = fmt.sampleRate) {
      let done = 0
      while (done < totalFrames) {
        const n = Math.min(frames, totalFrames - done)
        r.pos = start + done * fmt.blockAlign
        if (!(await r.need(n * fmt.blockAlign))) return
        yield decodePcm(r.peek(n * fmt.blockAlign), fmt, n)
        done += n
      }
    },
  }
}

/** Interleaved little-endian PCM to planar floats, scaled as ffmpeg scales them. */
function decodePcm(
  b: Uint8Array,
  fmt: WavFormat,
  frames: number
): Float32Array<ArrayBuffer>[] {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const width = fmt.bits / 8
  const out = Array.from(
    { length: fmt.channels },
    () => new Float32Array(frames)
  )
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < fmt.channels; c++) {
      const o = f * fmt.blockAlign + c * width
      let v: number
      if (fmt.float)
        v = width === 4 ? view.getFloat32(o, true) : view.getFloat64(o, true)
      else if (width === 1) v = (b[o] - 128) / 128
      else if (width === 2) v = view.getInt16(o, true) / 32768
      else if (width === 3)
        v = (((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) << 8) >> 8) / 8388608
      else v = view.getInt32(o, true) / 2147483648
      out[c][f] = v
    }
  }
  return out
}

// ── MP3 ────────────────────────────────────────────────────────────────────

const MP3_BITRATES = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
}
const MP3_RATES = [44100, 48000, 32000]

interface Mp3Frame {
  length: number
  sampleRate: number
  channels: number
  samples: number
  /** Version and sample-rate bits: every frame of a stream shares them. */
  key: number
}

/** An MPEG-1/2/2.5 Layer III frame header at `b[o]`, or null. */
export function mp3FrameHeader(b: Uint8Array, o = 0): Mp3Frame | null {
  if (b.length < o + 4 || b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0)
    return null
  const version = (b[o + 1] >> 3) & 3 // 0: 2.5, 2: 2, 3: 1
  const layer = (b[o + 1] >> 1) & 3 // 1: Layer III
  const bitrateIndex = b[o + 2] >> 4
  const rateIndex = (b[o + 2] >> 2) & 3
  if (
    version === 1 ||
    layer !== 1 ||
    bitrateIndex === 0 ||
    bitrateIndex === 15 ||
    rateIndex === 3
  ) {
    return null
  }
  const mpeg1 = version === 3
  const kbps = (mpeg1 ? MP3_BITRATES.v1 : MP3_BITRATES.v2)[bitrateIndex]
  const sampleRate = MP3_RATES[rateIndex] / (mpeg1 ? 1 : version === 2 ? 2 : 4)
  const padding = (b[o + 2] >> 1) & 1
  return {
    length:
      Math.floor(((mpeg1 ? 144000 : 72000) * kbps) / sampleRate) + padding,
    sampleRate,
    channels: b[o + 3] >> 6 === 3 ? 1 : 2,
    samples: mpeg1 ? 1152 : 576,
    key: ((b[o + 1] >> 3) & 3) * 4 + rateIndex,
  }
}

/** Frames in a Xing/Info or VBRI header frame, or null when it isn't one. */
function mp3InfoFrames(b: Uint8Array, h: Mp3Frame): number | null {
  const mpeg1 = h.samples === 1152
  const side = mpeg1 ? (h.channels === 1 ? 17 : 32) : h.channels === 1 ? 9 : 17
  const tag = ascii(b, 4 + side, 4)
  if (tag === 'Xing' || tag === 'Info') {
    const flags = u32be(b, 8 + side)
    return flags & 1 ? u32be(b, 12 + side) : 0
  }
  if (ascii(b, 36, 4) === 'VBRI') return u32be(b, 50)
  return null
}

/** Skips any ID3v2 tags at `r.pos`. */
async function skipId3v2(r: ByteReader): Promise<void> {
  while ((await r.need(10)) && ascii(r.peek(3), 0, 3) === 'ID3') {
    const b = r.peek(10)
    const size =
      ((b[6] & 0x7f) << 21) |
      ((b[7] & 0x7f) << 14) |
      ((b[8] & 0x7f) << 7) |
      (b[9] & 0x7f)
    r.pos += 10 + size + (b[5] & 0x10 ? 10 : 0)
  }
}

/** Bytes searched for the next frame when sync is lost (junk, a stray tag). */
const MP3_RESYNC_BYTES = 64 * 1024

/**
 * Moves `r.pos` to the next frame whose following frame also checks out
 * (same version and rate), within {@link MP3_RESYNC_BYTES}. False when none.
 */
async function mp3Sync(r: ByteReader, key?: number): Promise<Mp3Frame | null> {
  const limit = r.pos + MP3_RESYNC_BYTES
  while (r.pos < limit && (await r.need(4))) {
    const h = mp3FrameHeader(r.peek(4))
    if (h && (key === undefined || h.key === key)) {
      // A frame at the very end has nothing after it to confirm it.
      if (r.pos + h.length + 4 > r.size)
        return r.pos + h.length <= r.size ? h : null
      if (await r.need(h.length + 4)) {
        const next = mp3FrameHeader(r.peek(4, h.length))
        if (next && next.key === h.key) return h
      }
    }
    r.pos++
  }
  return null
}

async function openMp3(
  r: ByteReader,
  start: number
): Promise<EncodedAudioTrack | null> {
  r.pos = start
  const first = await mp3Sync(r)
  if (!first) return null
  const frameStart = r.pos
  // The first frame may be LAME's Xing/Info frame: a header, not audio.
  await r.need(Math.max(first.length, 54))
  const infoFrames = mp3InfoFrames(r.peek(Math.max(first.length, 54)), first)
  const audioStart =
    infoFrames === null ? frameStart : frameStart + first.length
  return {
    kind: 'encoded',
    container: 'mp3',
    codec: 'mp3',
    sampleRate: first.sampleRate,
    numberOfChannels: first.channels,
    duration: infoFrames
      ? (infoFrames * first.samples) / first.sampleRate
      : null,
    async *packets() {
      r.pos = audioStart
      let samples = 0
      for (;;) {
        let h = (await r.need(4)) ? mp3FrameHeader(r.peek(4)) : null
        if (!h || h.key !== first.key) h = await mp3Sync(r, first.key)
        if (!h || !(await r.need(h.length))) return
        yield {
          data: r.take(h.length),
          timestamp: Math.round((samples * 1e6) / h.sampleRate),
          duration: Math.round((h.samples * 1e6) / h.sampleRate),
        }
        samples += h.samples
      }
    },
  }
}

// ── FLAC ───────────────────────────────────────────────────────────────────

const CRC8 = new Uint8Array(256)
const CRC16 = new Uint16Array(256)
for (let i = 0; i < 256; i++) {
  let c8 = i
  let c16 = i << 8
  for (let j = 0; j < 8; j++) {
    c8 = c8 & 0x80 ? ((c8 << 1) ^ 0x07) & 0xff : (c8 << 1) & 0xff
    c16 = c16 & 0x8000 ? ((c16 << 1) ^ 0x8005) & 0xffff : (c16 << 1) & 0xffff
  }
  CRC8[i] = c8
  CRC16[i] = c16
}

function crc8(b: Uint8Array, start: number, end: number): number {
  let c = 0
  for (let i = start; i < end; i++) c = CRC8[c ^ b[i]]
  return c
}

function crc16(b: Uint8Array, start: number, end: number): number {
  let c = 0
  for (let i = start; i < end; i++)
    c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ b[i]]
  return c
}

/** What a FLAC `STREAMINFO` block says. */
export interface FlacStreamInfo {
  minBlockSize: number
  maxBlockSize: number
  maxFrameSize: number
  sampleRate: number
  channels: number
  bitsPerSample: number
  totalSamples: number
}

/** The 34-byte body of a `STREAMINFO` metadata block. */
export function parseFlacStreamInfo(b: Uint8Array): FlacStreamInfo {
  return {
    minBlockSize: (b[0] << 8) | b[1],
    maxBlockSize: (b[2] << 8) | b[3],
    maxFrameSize: (b[7] << 16) | (b[8] << 8) | b[9],
    sampleRate: (b[10] << 12) | (b[11] << 4) | (b[12] >> 4),
    channels: ((b[12] >> 1) & 7) + 1,
    bitsPerSample: (((b[12] & 1) << 4) | (b[13] >> 4)) + 1,
    totalSamples: (b[13] & 0x0f) * 2 ** 32 + u32be(b, 14),
  }
}

/** WebCodecs' FLAC description: `fLaC` and the STREAMINFO block, marked last. */
export function flacDescription(
  streamInfo: Uint8Array
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(4 + 4 + 34)
  out.set([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34])
  out.set(streamInfo.subarray(0, 34), 8)
  return out
}

const FLAC_RATES = [
  0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000,
  96000,
]

interface FlacFrameHeader {
  /** The first sample's index, from the frame or sample number. */
  firstSample: number
  blockSize: number
}

/**
 * A FLAC frame header at `b[o]` (RFC 9639 section 9.1), checked against its
 * CRC-8 and the stream's channel count, or null.
 */
export function flacFrameHeader(
  b: Uint8Array,
  o: number,
  info: FlacStreamInfo
): FlacFrameHeader | null {
  if (b.length < o + 6 || b[o] !== 0xff || (b[o + 1] & 0xfe) !== 0xf8)
    return null
  const variable = b[o + 1] & 1
  const sizeCode = b[o + 2] >> 4
  const rateCode = b[o + 2] & 0x0f
  const channelCode = b[o + 3] >> 4
  if (sizeCode === 0 || rateCode === 15 || channelCode > 10 || b[o + 3] & 1)
    return null
  const channels = channelCode < 8 ? channelCode + 1 : 2
  if (channels !== info.channels) return null

  // The frame or sample number, coded like UTF-8 (up to 7 bytes).
  let p = o + 4
  const lead = b[p]
  let extra = 0
  if (lead < 0x80) extra = 0
  else if ((lead & 0xe0) === 0xc0) extra = 1
  else if ((lead & 0xf0) === 0xe0) extra = 2
  else if ((lead & 0xf8) === 0xf0) extra = 3
  else if ((lead & 0xfc) === 0xf8) extra = 4
  else if ((lead & 0xfe) === 0xfc) extra = 5
  else if (lead === 0xfe) extra = 6
  else return null
  if (b.length < p + 1 + extra + 3) return null
  let number = extra ? lead & (0x7f >> (extra + 1)) : lead
  for (let i = 1; i <= extra; i++) {
    if ((b[p + i] & 0xc0) !== 0x80) return null
    number = number * 64 + (b[p + i] & 0x3f)
  }
  p += 1 + extra

  let blockSize: number
  if (sizeCode === 1) blockSize = 192
  else if (sizeCode <= 5) blockSize = 576 << (sizeCode - 2)
  else if (sizeCode === 6) blockSize = b[p++] + 1
  else if (sizeCode === 7) blockSize = ((b[p++] << 8) | b[p++]) + 1
  else blockSize = 256 << (sizeCode - 8)

  if (rateCode === 12) p += 1
  else if (rateCode === 13 || rateCode === 14) p += 2
  else if (rateCode && FLAC_RATES[rateCode] !== info.sampleRate) return null

  if (b.length < p + 1 || crc8(b, o, p) !== b[p]) return null
  return {
    firstSample: variable ? number : number * info.minBlockSize,
    blockSize,
  }
}

/** Largest frame we look for the end of when STREAMINFO doesn't say. */
const FLAC_MAX_FRAME = 1024 * 1024

async function openFlac(
  r: ByteReader,
  start: number
): Promise<EncodedAudioTrack | null> {
  r.pos = start + 4
  let info: FlacStreamInfo | null = null
  let streamInfo: Uint8Array | null = null
  for (;;) {
    if (!(await r.need(4))) return null
    const h = r.peek(4)
    const last = h[0] & 0x80
    const type = h[0] & 0x7f
    const size = (h[1] << 16) | (h[2] << 8) | h[3]
    r.pos += 4
    if (type === 0) {
      if (size < 34 || !(await r.need(34))) return null
      streamInfo = r.peek(34).slice()
      info = parseFlacStreamInfo(streamInfo)
    }
    r.pos += size
    if (last) break
  }
  if (!info || !streamInfo || !info.sampleRate) return null
  const audioStart = r.pos
  const streamInfoBytes = streamInfo
  const flac = info
  return {
    kind: 'encoded',
    container: 'flac',
    codec: 'flac',
    sampleRate: flac.sampleRate,
    numberOfChannels: flac.channels,
    description: flacDescription(streamInfoBytes),
    duration: flac.totalSamples ? flac.totalSamples / flac.sampleRate : null,
    packets: () => flacFrames(r, audioStart, flac),
  }
}

/**
 * Native FLAC frames. A frame has no length field: it ends where the next
 * valid header starts, and its CRC-16 confirms the cut (a sync pattern can
 * appear inside compressed data).
 */
async function* flacFrames(
  r: ByteReader,
  start: number,
  info: FlacStreamInfo
): AsyncGenerator<AudioPacket> {
  r.pos = start
  const maxFrame = info.maxFrameSize || FLAC_MAX_FRAME
  for (;;) {
    // Find this frame's header (skips junk between frames, if any).
    let header: FlacFrameHeader | null = null
    while (await r.need(16)) {
      header = flacFrameHeader(r.peek(16), 0, info)
      if (header) break
      r.pos++
    }
    if (!header) return
    const want = Math.min(maxFrame + 16, r.size - r.pos)
    await r.need(want)
    const b = r.peek(Math.min(want, r.buffered))
    let end = -1
    for (let i = 2; i + 1 < b.length; i++) {
      if (b[i] !== 0xff || (b[i + 1] & 0xfe) !== 0xf8) continue
      if (flacFrameHeader(b, i, info) && crc16(b, 0, i) === 0) {
        end = i
        break
      }
    }
    // The last frame runs to the end of the file.
    if (end < 0) {
      if (r.pos + b.length !== r.size || crc16(b, 0, b.length) !== 0) return
      end = b.length
    }
    yield {
      data: r.take(end),
      timestamp: Math.round((header.firstSample * 1e6) / info.sampleRate),
      duration: Math.round((header.blockSize * 1e6) / info.sampleRate),
    }
  }
}

// ── Ogg ────────────────────────────────────────────────────────────────────

interface OggPage {
  serial: number
  granule: number
  /** Bit 0: continues a packet; bit 1: first page; bit 2: last page. */
  flags: number
  segments: Uint8Array
  body: Uint8Array
}

/** Largest Ogg page: 27 header bytes, 255 lacing values, 255 × 255 body. */
const OGG_MAX_PAGE = 27 + 255 + 255 * 255

/** The next page with a valid CRC from `r.pos`, resyncing past junk. */
async function nextOggPage(r: ByteReader): Promise<OggPage | null> {
  while (await r.need(27)) {
    const h = r.peek(27)
    if (
      h[0] !== 0x4f ||
      h[1] !== 0x67 ||
      h[2] !== 0x67 ||
      h[3] !== 0x53 ||
      h[4] !== 0
    ) {
      r.pos++
      continue
    }
    const nSeg = h[26]
    if (!(await r.need(27 + nSeg))) return null
    const segments = r.peek(nSeg, 27)
    let bodySize = 0
    for (const s of segments) bodySize += s
    const total = 27 + nSeg + bodySize
    if (!(await r.need(total))) return null
    const page = r.peek(total).slice()
    const crc = u32le(page, 22)
    page.fill(0, 22, 26)
    if (oggCrc(page) !== crc) {
      r.pos++
      continue
    }
    r.pos += total
    const view = new DataView(page.buffer)
    return {
      serial: u32le(page, 14),
      // Granules beyond 2^53 don't occur in audio; -1 means "no packet ends here".
      granule: Number(view.getBigInt64(6, true)),
      flags: page[5],
      segments: page.subarray(27, 27 + nSeg),
      body: page.subarray(27 + nSeg),
    }
  }
  return null
}

/** One logical stream's packets, each with the granule of the page it ended on. */
async function* oggPackets(
  r: ByteReader,
  start: number,
  serial: number
): AsyncGenerator<{
  data: Uint8Array<ArrayBuffer>
  granule: number
  pageStartGranule: number
}> {
  r.pos = start
  let parts: Uint8Array[] = []
  let lastGranule = 0
  for (;;) {
    const page = await nextOggPage(r)
    if (!page) return
    if (page.serial !== serial) continue
    if (!(page.flags & 1)) parts = [] // a fresh page drops an unfinished packet
    let offset = 0
    const ended: Uint8Array<ArrayBuffer>[] = []
    for (let i = 0; i < page.segments.length; i++) {
      const len = page.segments[i]
      parts.push(page.body.subarray(offset, offset + len))
      offset += len
      if (len < 255) {
        const size = parts.reduce((n, p) => n + p.length, 0)
        const data = new Uint8Array(size)
        let at = 0
        for (const p of parts) {
          data.set(p, at)
          at += p.length
        }
        ended.push(data)
        parts = []
      }
    }
    for (const data of ended)
      yield { data, granule: page.granule, pageStartGranule: lastGranule }
    if (page.granule >= 0 && ended.length) lastGranule = page.granule
    if (page.flags & 4) return
  }
}

/** Samples (48 kHz) in one Opus packet, from its TOC byte (RFC 6716 3.1). */
export function opusPacketSamples(packet: Uint8Array): number {
  if (!packet.length) return 0
  const config = packet[0] >> 3
  const frameSize =
    config < 12
      ? [480, 960, 1920, 2880][config & 3]
      : config < 16
        ? [480, 960][config & 1]
        : [120, 240, 480, 960][config & 3]
  const code = packet[0] & 3
  const frames =
    code === 0 ? 1 : code < 3 ? 2 : packet.length > 1 ? packet[1] & 0x3f : 0
  return frameSize * frames
}

/** Xiph lacing of the three Vorbis headers: WebCodecs' Vorbis description. */
function xiphLace(headers: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const lace = (n: number) => [...Array(Math.floor(n / 255)).fill(255), n % 255]
  const prefix = [
    headers.length - 1,
    ...headers.slice(0, -1).flatMap((h) => lace(h.length)),
  ]
  const out = new Uint8Array(
    prefix.length + headers.reduce((n, h) => n + h.length, 0)
  )
  out.set(prefix)
  let at = prefix.length
  for (const h of headers) {
    out.set(h, at)
    at += h.length
  }
  return out
}

async function openOgg(r: ByteReader): Promise<EncodedAudioTrack | null> {
  // The first page of each stream is its BOS page; take the first audio one.
  r.pos = 0
  let first: OggPage | null = null
  let firstPacket: Uint8Array | null = null
  for (;;) {
    const page = await nextOggPage(r)
    if (!page || !(page.flags & 2)) return null
    const len = page.segments[0] ?? 0
    const head = page.body.subarray(0, len)
    if (
      ascii(head, 0, 8) === 'OpusHead' ||
      ascii(head, 1, 6) === 'vorbis' ||
      ascii(head, 1, 4) === 'FLAC'
    ) {
      first = page
      firstPacket = head
      break
    }
  }
  const serial = first.serial
  const packets = oggPackets(r, 0, serial)

  if (ascii(firstPacket, 0, 8) === 'OpusHead') {
    const head = (await packets.next()).value?.data
    if (!head || head.length < 19) return null
    const preSkip = u16le(head, 10)
    return {
      kind: 'encoded',
      container: 'ogg',
      codec: 'opus',
      sampleRate: 48000,
      numberOfChannels: head[9],
      description: head,
      duration: await oggDuration(r, serial, 48000, preSkip),
      async *packets() {
        // The first two packets are OpusHead and OpusTags.
        let samples = -preSkip
        let index = 0
        for await (const p of oggPackets(r, 0, serial)) {
          if (index++ < 2) continue
          const n = opusPacketSamples(p.data)
          yield {
            data: p.data,
            timestamp: Math.round((samples * 1e6) / 48000),
            duration: Math.round((n * 1e6) / 48000),
          }
          samples += n
        }
      },
    }
  }

  if (ascii(firstPacket, 1, 6) === 'vorbis') {
    const headers: Uint8Array<ArrayBuffer>[] = []
    for (let i = 0; i < 3; i++) {
      const p = (await packets.next()).value
      if (!p || p.data[0] !== 2 * i + 1 || ascii(p.data, 1, 6) !== 'vorbis')
        return null
      headers.push(p.data)
    }
    const id = headers[0]
    const sampleRate = u32le(id, 12)
    return {
      kind: 'encoded',
      container: 'ogg',
      codec: 'vorbis',
      sampleRate,
      numberOfChannels: id[11],
      description: xiphLace(headers),
      duration: await oggDuration(r, serial, sampleRate, 0),
      async *packets() {
        let skipped = 0
        for await (const p of oggPackets(r, 0, serial)) {
          if (skipped < 3) {
            skipped++
            continue
          }
          // Exact per-packet times need the setup header's block sizes; the
          // page's starting granule is a monotonic stand-in.
          yield {
            data: p.data,
            timestamp: Math.round(
              (Math.max(0, p.pageStartGranule) * 1e6) / sampleRate
            ),
          }
        }
      },
    }
  }

  // FLAC in Ogg: 0x7F "FLAC", version, header count, "fLaC", STREAMINFO.
  const map = (await packets.next()).value?.data
  if (!map || map.length < 13 + 4 + 34 || ascii(map, 9, 4) !== 'fLaC')
    return null
  const streamInfoBytes = map.slice(17, 17 + 34)
  const info = parseFlacStreamInfo(streamInfoBytes)
  const headerPackets = (map[7] << 8) | map[8]
  return {
    kind: 'encoded',
    container: 'ogg',
    codec: 'flac',
    sampleRate: info.sampleRate,
    numberOfChannels: info.channels,
    description: flacDescription(streamInfoBytes),
    // Ogg FLAC encoders often write 0 total samples; the last granule knows.
    duration: info.totalSamples
      ? info.totalSamples / info.sampleRate
      : await oggDuration(r, serial, info.sampleRate, 0),
    async *packets() {
      let index = 0
      for await (const p of oggPackets(r, 0, serial)) {
        if (index++ <= headerPackets) continue
        const header = flacFrameHeader(p.data, 0, info)
        if (!header) continue
        yield {
          data: p.data,
          timestamp: Math.round((header.firstSample * 1e6) / info.sampleRate),
          duration: Math.round((header.blockSize * 1e6) / info.sampleRate),
        }
      }
    },
  }
}

/**
 * Seconds in an Ogg stream, from the granule of its last page: one read of
 * the file's tail. Null when no page there belongs to the stream.
 */
async function oggDuration(
  r: ByteReader,
  serial: number,
  rate: number,
  preSkip: number
): Promise<number | null> {
  const saved = r.pos
  const tailStart = Math.max(0, r.size - OGG_MAX_PAGE)
  const tail = await r.source.read(tailStart, r.size)
  r.pos = saved
  for (let i = tail.length - 27; i >= 0; i--) {
    if (
      tail[i] !== 0x4f ||
      ascii(tail, i, 4) !== 'OggS' ||
      u32le(tail, i + 14) !== serial
    )
      continue
    const granule = Number(
      new DataView(tail.buffer, tail.byteOffset).getBigInt64(i + 6, true)
    )
    if (granule >= 0) return (granule - preSkip) / rate
  }
  return null
}

// ── Entry point ────────────────────────────────────────────────────────────

/**
 * Opens an audio file by its bytes, not its name: WAV, MP3, FLAC, Ogg (Opus,
 * Vorbis, FLAC), and the sound track of MP4/MOV and Matroska/WebM files.
 * Null for anything else, or a header that doesn't check out.
 *
 * @example
 * const track = await openAudio(blobSource(file))
 * if (track?.kind === 'encoded') for await (const p of track.packets()) decoder.decode(...)
 */
export async function openAudio(
  source: ByteSource
): Promise<AudioTrack | null> {
  const r = new ByteReader(source)
  if (!(await r.need(Math.min(12, r.size)))) return null
  const head = r.peek(Math.min(12, r.size))
  const magic = ascii(head, 0, 4)
  if (magic === 'RIFF' && ascii(head, 8, 4) === 'WAVE') return openWav(r)
  if (magic === 'OggS') return openOgg(r)
  if (isMatroska(head)) return openMatroskaAudio(r)
  if (isMp4(head)) return openMp4Audio(source)
  // Taggers put ID3v2 in front of MP3s, and some in front of FLAC files too.
  await skipId3v2(r)
  const start = r.pos
  if ((await r.need(4)) && ascii(r.peek(4), 0, 4) === 'fLaC')
    return openFlac(r, start)
  return openMp3(r, start)
}
