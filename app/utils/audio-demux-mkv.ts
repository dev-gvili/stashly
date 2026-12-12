/**
 * The sound track of a Matroska or WebM file (MKV, MKA, WebM, and the WebM
 * a browser's MediaRecorder writes), as packets for WebCodecs. Reads the
 * header, then walks the clusters in order, reading audio blocks and
 * skipping video ones by size, so a large video block is never read whole.
 *
 * Handles clusters of unknown size (live recordings), and Xiph, EBML and
 * fixed-size lacing. Codecs: AAC, Opus, Vorbis, FLAC and MP3 get the codec
 * string and description WebCodecs needs; anything else keeps its Matroska
 * codec id, so the decoder can name it. A track whose blocks are compressed
 * (Matroska's ContentEncoding) is not read.
 */

import {
  ByteReader,
  flacDescription,
  opusPacketSamples,
  parseFlacStreamInfo,
  type AudioPacket,
  type EncodedAudioTrack,
} from '@/utils/audio-demux'
import {
  isMatroska,
  readFloat,
  readString,
  readUint,
  readVint,
} from '@/utils/video-container'

const ID = {
  ebml: 0x1a45dfa3,
  docType: 0x4282,
  segment: 0x18538067,
  seekHead: 0x114d9b74,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  codecId: 0x86,
  codecPrivate: 0x63a2,
  defaultDuration: 0x23e383,
  codecDelay: 0x56aa,
  contentEncodings: 0x6d80,
  audio: 0xe1,
  samplingFrequency: 0xb5,
  outputSamplingFrequency: 0x78b5,
  channels: 0x9f,
  cluster: 0x1f43b675,
  timecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  cues: 0x1c53bb6b,
  tags: 0x1254c367,
  chapters: 0x1043a770,
  attachments: 0x1941a469,
} as const

/** Elements that end a cluster of unknown size. */
const TOP_LEVEL: ReadonlySet<number> = new Set([
  ID.ebml,
  ID.segment,
  ID.seekHead,
  ID.info,
  ID.tracks,
  ID.cluster,
  ID.cues,
  ID.tags,
  ID.chapters,
  ID.attachments,
])

/** Largest header element read whole (Tracks with big CodecPrivates). */
const MAX_HEADER_ELEMENT = 4 * 1024 * 1024
/** Largest block read; audio blocks are a few KB. */
const MAX_BLOCK = 16 * 1024 * 1024

interface Element {
  id: number
  /** Where the payload starts. */
  start: number
  /** Payload size, or null when the size is unknown. */
  size: number | null
}

/** Reads the element header at `r.pos` and moves past it. */
async function readElement(r: ByteReader): Promise<Element | null> {
  const want = Math.min(12, r.size - r.pos)
  if (want < 2 || !(await r.need(want))) return null
  const bytes = r.peek(want)
  const id = readVint(bytes, 0, true)
  if (!id) return null
  const size = readVint(bytes, id.length, false)
  if (!size) return null
  r.pos += id.length + size.length
  return { id: id.value, start: r.pos, size: size.unknown ? null : size.value }
}

/** The children of an element held whole in `bytes`. */
function* children(
  bytes: Uint8Array,
  start = 0,
  end = bytes.length
): Generator<{ id: number; start: number; end: number }> {
  let pos = start
  while (pos < end) {
    const id = readVint(bytes, pos, true)
    if (!id) return
    const size = readVint(bytes, pos + id.length, false)
    if (!size) return
    const dataStart = pos + id.length + size.length
    const dataEnd = size.unknown ? end : Math.min(end, dataStart + size.value)
    yield { id: id.value, start: dataStart, end: dataEnd }
    pos = dataEnd
  }
}

interface AudioTrackEntry {
  number: number
  codec: string
  sampleRate: number
  numberOfChannels: number
  description?: Uint8Array<ArrayBuffer>
  /** Nanoseconds per frame, when the header says. */
  defaultDuration?: number
  /** Nanoseconds of encoder delay block times include (Opus pre-skip, AAC priming). */
  codecDelay: number
}

const MATROSKA_AUDIO: Record<string, string> = {
  A_OPUS: 'opus',
  A_VORBIS: 'vorbis',
  A_FLAC: 'flac',
  'A_MPEG/L3': 'mp3',
}

/** The first audio track in a Tracks element, if Earmark can read it. */
function findAudioTrack(bytes: Uint8Array): AudioTrackEntry | null {
  for (const entry of children(bytes)) {
    if (entry.id !== ID.trackEntry) continue
    let type = 0
    let number = 0
    let codecId = ''
    let priv: Uint8Array<ArrayBuffer> | undefined
    let defaultDuration: number | undefined
    let codecDelay = 0
    let compressed = false
    let rate = 0
    let outputRate = 0
    let channels = 1
    for (const el of children(bytes, entry.start, entry.end)) {
      if (el.id === ID.trackType) type = readUint(bytes, el.start, el.end)
      else if (el.id === ID.trackNumber)
        number = readUint(bytes, el.start, el.end)
      else if (el.id === ID.codecId)
        codecId = readString(bytes, el.start, el.end)
      else if (el.id === ID.codecPrivate) priv = bytes.slice(el.start, el.end)
      else if (el.id === ID.defaultDuration)
        defaultDuration = readUint(bytes, el.start, el.end)
      else if (el.id === ID.codecDelay)
        codecDelay = readUint(bytes, el.start, el.end)
      else if (el.id === ID.contentEncodings) compressed = true
      else if (el.id === ID.audio) {
        for (const a of children(bytes, el.start, el.end)) {
          if (a.id === ID.samplingFrequency)
            rate = readFloat(bytes, a.start, a.end) ?? 0
          else if (a.id === ID.outputSamplingFrequency)
            outputRate = readFloat(bytes, a.start, a.end) ?? 0
          else if (a.id === ID.channels)
            channels = readUint(bytes, a.start, a.end)
        }
      }
    }
    if (type !== 2) continue
    if (compressed) return null

    let codec = MATROSKA_AUDIO[codecId] ?? codecId
    let description = priv
    let sampleRate = outputRate || rate
    if (codecId === 'A_AAC') {
      // CodecPrivate is the AudioSpecificConfig.
      if (!priv || priv.length < 2) return null
      let objectType = priv[0] >> 3
      if (objectType === 31)
        objectType = 32 + (((priv[0] & 7) << 3) | (priv[1] >> 5))
      codec = `mp4a.40.${objectType}`
    } else if (codecId === 'A_FLAC') {
      // CodecPrivate is "fLaC" and the metadata blocks, STREAMINFO first.
      if (!priv || priv.length < 42) return null
      const streamInfo = priv.slice(8, 8 + 34)
      const info = parseFlacStreamInfo(streamInfo)
      description = flacDescription(streamInfo)
      sampleRate = info.sampleRate
      channels = info.channels
    } else if (codecId === 'A_OPUS') {
      sampleRate = 48000
    } else if (codecId === 'A_MPEG/L3') {
      description = undefined
    }
    return {
      number,
      codec,
      sampleRate: Math.round(sampleRate),
      numberOfChannels: channels,
      description,
      defaultDuration,
      codecDelay,
    }
  }
  return null
}

/** The frames of one (Simple)Block, unlaced. `headerEnd` is where the frames (or lace sizes) start. */
export function unlace(
  block: Uint8Array,
  headerEnd: number
): Uint8Array<ArrayBuffer>[] | null {
  const flags = block[headerEnd - 1]
  const lacing = (flags >> 1) & 3
  if (lacing === 0) return [block.slice(headerEnd)]
  const count = block[headerEnd] + 1
  let pos = headerEnd + 1
  const sizes: number[] = []
  if (lacing === 1) {
    // Xiph: each size as 255s and a remainder; the last frame takes the rest.
    for (let i = 0; i < count - 1; i++) {
      let size = 0
      let byte: number
      do {
        byte = block[pos++]
        if (byte === undefined) return null
        size += byte
      } while (byte === 255)
      sizes.push(size)
    }
  } else if (lacing === 3) {
    // EBML: the first size, then signed differences.
    const first = readVint(block, pos, false)
    if (!first) return null
    pos += first.length
    sizes.push(first.value)
    for (let i = 1; i < count - 1; i++) {
      const diff = readVint(block, pos, false)
      if (!diff) return null
      pos += diff.length
      const bias = 2 ** (7 * diff.length - 1) - 1
      sizes.push(sizes[i - 1] + diff.value - bias)
    }
  } else {
    // Fixed: equal shares.
    const each = (block.length - pos) / count
    if (!Number.isInteger(each)) return null
    for (let i = 0; i < count - 1; i++) sizes.push(each)
  }
  const used = sizes.reduce((a, b) => a + b, 0)
  if (used > block.length - pos || sizes.some((s) => s < 0)) return null
  sizes.push(block.length - pos - used)
  const frames: Uint8Array<ArrayBuffer>[] = []
  for (const size of sizes) {
    frames.push(block.slice(pos, pos + size))
    pos += size
  }
  return frames
}

/**
 * Opens the first audio track of a Matroska/WebM file. Null when the bytes
 * aren't Matroska, there's no audio track, or its blocks are compressed.
 */
export async function openMatroskaAudio(
  r: ByteReader
): Promise<EncodedAudioTrack | null> {
  r.pos = 0
  if (!(await r.need(Math.min(4, r.size))) || !isMatroska(r.peek(4)))
    return null

  const ebml = await readElement(r)
  if (!ebml || ebml.size === null || !(await r.need(ebml.size))) return null
  let docType = 'matroska'
  const ebmlBytes = r.take(ebml.size)
  for (const el of children(ebmlBytes)) {
    if (el.id === ID.docType) docType = readString(ebmlBytes, el.start, el.end)
  }

  const segment = await readElement(r)
  if (!segment || segment.id !== ID.segment) return null
  const segmentEnd =
    segment.size === null
      ? r.size
      : Math.min(r.size, segment.start + segment.size)

  let timecodeScale = 1_000_000
  let duration: number | null = null
  let track: AudioTrackEntry | null = null
  let firstCluster = -1
  while (r.pos < segmentEnd) {
    const at = r.pos
    const el = await readElement(r)
    if (!el) break
    if (el.id === ID.cluster) {
      firstCluster = at
      break
    }
    if (el.size === null) return null
    if (
      (el.id === ID.info || el.id === ID.tracks) &&
      el.size <= MAX_HEADER_ELEMENT
    ) {
      if (!(await r.need(el.size))) return null
      const bytes = r.take(el.size)
      if (el.id === ID.tracks) {
        track = findAudioTrack(bytes)
        if (!track) return null
      } else {
        let raw: number | null = null
        for (const c of children(bytes)) {
          if (c.id === ID.timecodeScale)
            timecodeScale = readUint(bytes, c.start, c.end) || timecodeScale
          else if (c.id === ID.duration) raw = readFloat(bytes, c.start, c.end)
        }
        if (raw && raw > 0) duration = (raw * timecodeScale) / 1e9
      }
      continue
    }
    r.pos = el.start + el.size
  }
  if (!track || firstCluster < 0) return null
  const audio = track

  const toMicros = (ticks: number) => Math.round((ticks * timecodeScale) / 1000)
  const frameMicros = (frame: Uint8Array): number | undefined => {
    if (audio.codec === 'opus')
      return Math.round((opusPacketSamples(frame) * 1e6) / 48000)
    return audio.defaultDuration
      ? Math.round(audio.defaultDuration / 1000)
      : undefined
  }

  /** The packets of one block held whole in `block`, at cluster time `base`. */
  function* blockPackets(
    block: Uint8Array,
    base: number
  ): Generator<AudioPacket> {
    const number = readVint(block, 0, false)
    if (
      !number ||
      number.value !== audio.number ||
      block.length < number.length + 3
    )
      return
    const relative =
      (((block[number.length] << 8) | block[number.length + 1]) << 16) >> 16
    const frames = unlace(block, number.length + 3)
    if (!frames) return
    let timestamp =
      toMicros(base + relative) - Math.round(audio.codecDelay / 1000)
    for (const data of frames) {
      const duration = frameMicros(data)
      yield { data, timestamp, ...(duration !== undefined ? { duration } : {}) }
      timestamp += duration ?? 0
    }
  }

  return {
    kind: 'encoded',
    container: docType === 'webm' ? 'webm' : 'matroska',
    codec: audio.codec,
    sampleRate: audio.sampleRate,
    numberOfChannels: audio.numberOfChannels,
    description: audio.description,
    duration,
    async *packets(): AsyncGenerator<AudioPacket> {
      r.pos = firstCluster
      while (r.pos < segmentEnd) {
        const el = await readElement(r)
        if (!el) return
        if (el.id !== ID.cluster) {
          if (el.size === null) return
          r.pos = el.start + el.size
          continue
        }
        const clusterEnd =
          el.size === null
            ? segmentEnd
            : Math.min(segmentEnd, el.start + el.size)
        let base = 0
        while (r.pos < clusterEnd) {
          const at = r.pos
          const child = await readElement(r)
          if (!child) return
          // A cluster of unknown size ends where the next top-level element starts.
          if (el.size === null && TOP_LEVEL.has(child.id)) {
            r.pos = at
            break
          }
          if (child.size === null) return
          const end = child.start + child.size
          if (child.id === ID.timecode) {
            if (!(await r.need(child.size))) return
            base = readUint(r.peek(child.size), 0, child.size)
          } else if (child.id === ID.simpleBlock && child.size <= MAX_BLOCK) {
            // Read the track number first, so a video block is skipped unread.
            const head = Math.min(child.size, 8)
            if (!(await r.need(head))) return
            const number = readVint(r.peek(head), 0, false)
            if (number?.value === audio.number && (await r.need(child.size))) {
              yield* blockPackets(r.peek(child.size), base)
            }
          } else if (child.id === ID.blockGroup && child.size <= MAX_BLOCK) {
            if (!(await r.need(child.size))) return
            const group = r.peek(child.size)
            for (const g of children(group)) {
              if (g.id === ID.block)
                yield* blockPackets(group.subarray(g.start, g.end), base)
            }
          }
          r.pos = end
        }
      }
    },
  }
}
