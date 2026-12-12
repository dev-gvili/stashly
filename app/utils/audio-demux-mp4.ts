/**
 * The sound track of an MP4, M4A or QuickTime (MOV) file, as packets for
 * WebCodecs: the same {@link EncodedAudioTrack} the rest of the audio reader
 * hands out. Reads `moov` (wherever it sits) for the sample tables, then
 * fetches the audio samples chunk by chunk, skipping the video between them.
 * Fragmented files (`moof` + `mdat`, as screen recorders and DASH write them)
 * are followed fragment by fragment.
 *
 * Codecs: AAC and MP3 (`mp4a` + `esds`), Opus (`Opus` + `dOps`) and FLAC
 * (`fLaC` + `dfLa`) get the codec string and description WebCodecs needs.
 * Anything else (ALAC, AC-3, PCM) comes out under its own name, so the
 * decoder can say plainly that it can't decode it.
 */

import type { AudioPacket, EncodedAudioTrack } from '@/utils/audio-demux'
import { flacDescription, parseFlacStreamInfo } from '@/utils/audio-demux'
import {
  child,
  fourCC,
  listBoxes,
  type Box,
  type ByteSource,
} from '@/utils/video-container'

/** Largest `moov` read: a long video's sample tables. */
const MAX_MOOV_BYTES = 64 * 1024 * 1024
/** Largest `moof` read; real ones are a few KB. */
const MAX_MOOF_BYTES = 8 * 1024 * 1024
/** Samples read together when they sit next to each other in the file. */
const MAX_RUN_BYTES = 1024 * 1024

/** True when the bytes start like an MP4 or QuickTime file. */
export function isMp4(head: Uint8Array): boolean {
  if (head.length < 8) return false
  const type = fourCC(head, 4)
  return ['ftyp', 'moov', 'wide', 'free', 'skip', 'mdat'].includes(type)
}

interface TopBox {
  type: string
  start: number
  end: number
}

/** The file's top-level boxes, read from their 16-byte headers alone. */
async function topBoxes(source: ByteSource): Promise<TopBox[]> {
  const out: TopBox[] = []
  let pos = 0
  while (pos + 8 <= source.size) {
    const h = await source.read(pos, Math.min(source.size, pos + 16))
    const view = new DataView(h.buffer, h.byteOffset, h.length)
    let size = view.getUint32(0)
    if (size === 1 && h.length >= 16) size = Number(view.getBigUint64(8))
    else if (size === 0) size = source.size - pos
    if (size < 8) break
    out.push({ type: fourCC(h, 4), start: pos, end: pos + size })
    pos += size
  }
  return out
}

interface SampleTables {
  timescale: number
  /** Track time where play starts (edit list), in track timescale. */
  startOffset: number
  sizes: (i: number) => number
  sampleCount: number
  chunkOffsets: number[]
  /** stsc runs: first chunk (0-based), samples per chunk. */
  chunkRuns: { firstChunk: number; samples: number }[]
  /** stts runs. */
  timeRuns: { count: number; delta: number }[]
}

interface Mp4AudioInfo {
  trackId: number
  codec: string
  sampleRate: number
  numberOfChannels: number
  description?: Uint8Array<ArrayBuffer>
  duration: number | null
  tables: SampleTables
  /** trex defaults, for fragments. */
  defaults: { duration: number; size: number }
}

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1]
const u32 = (b: Uint8Array, o: number) =>
  ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const i32 = (b: Uint8Array, o: number) =>
  (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]
const u64 = (b: Uint8Array, o: number) => u32(b, o) * 2 ** 32 + u32(b, o + 4)

/** An MPEG-4 descriptor's tag, size and where its payload starts. */
function descriptor(
  b: Uint8Array,
  pos: number
): { tag: number; start: number; end: number } | null {
  if (pos >= b.length) return null
  const tag = b[pos++]
  let size = 0
  for (let i = 0; i < 4; i++) {
    const byte = b[pos++]
    if (byte === undefined) return null
    size = (size << 7) | (byte & 0x7f)
    if (!(byte & 0x80)) break
  }
  return { tag, start: pos, end: pos + size }
}

/** `esds` → the codec string and AudioSpecificConfig. */
function readEsds(
  b: Uint8Array,
  esds: Box
): { codec: string; description?: Uint8Array<ArrayBuffer> } | null {
  const es = descriptor(b, esds.dataStart + 4)
  if (!es || es.tag !== 0x03) return null
  let pos = es.start + 2
  const flags = b[pos++]
  if (flags & 0x80) pos += 2
  if (flags & 0x40) pos += 1 + b[pos]
  if (flags & 0x20) pos += 2
  const config = descriptor(b, pos)
  if (!config || config.tag !== 0x04) return null
  const objectType = b[config.start]
  // 0x69 and 0x6B are MPEG-2 and MPEG-1 audio: MP3.
  if (objectType === 0x69 || objectType === 0x6b) return { codec: 'mp3' }
  // 0x40 is MPEG-4 audio; 0x66–0x68 are the MPEG-2 AAC profiles.
  if (objectType !== 0x40 && (objectType < 0x66 || objectType > 0x68)) {
    return { codec: `mp4a.${objectType.toString(16)}` }
  }
  const info = descriptor(b, config.start + 13)
  if (!info || info.tag !== 0x05 || info.end > config.end) return null
  const asc = b.slice(info.start, info.end)
  let objectTypeId = asc[0] >> 3
  if (objectTypeId === 31)
    objectTypeId = 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5))
  return { codec: `mp4a.40.${objectTypeId}`, description: asc }
}

/** `dOps` (big-endian, ISO) → the OpusHead packet WebCodecs takes. */
function opusHeadFromDops(b: Uint8Array, dops: Box): Uint8Array<ArrayBuffer> {
  const d = b.subarray(dops.dataStart, dops.end)
  const family = d[10]
  const table = family === 0 ? 0 : 2 + d[1]
  const out = new Uint8Array(19 + table)
  out.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 1, d[1]])
  const view = new DataView(out.buffer)
  view.setUint16(10, u16(d, 2), true)
  view.setUint32(12, u32(d, 4), true)
  view.setInt16(16, (u16(d, 8) << 16) >> 16, true)
  out[18] = family
  out.set(d.subarray(11, 11 + table), 19)
  return out
}

/** `dfLa` → "fLaC" + STREAMINFO, as WebCodecs takes FLAC. */
function flacFromDfla(b: Uint8Array, dfla: Box) {
  // FullBox header (4), then metadata blocks; STREAMINFO comes first.
  const block = dfla.dataStart + 4
  if ((b[block] & 0x7f) !== 0) return null
  const streamInfo = b.slice(block + 4, block + 4 + 34)
  return {
    description: flacDescription(streamInfo),
    info: parseFlacStreamInfo(streamInfo),
  }
}

/** Children of a sample entry, past its fields (QuickTime v1/v2 are longer). */
function sampleEntryChildren(b: Uint8Array, entry: Box): Box[] {
  const version = u16(b, entry.dataStart + 8)
  const fields = version === 1 ? 44 : version === 2 ? 64 : 28
  const kids = listBoxes(
    b,
    entry.dataStart + fields,
    Math.min(entry.end, b.length)
  )
  // QuickTime wraps esds in a `wave` box.
  const wave = kids.find((k) => k.type === 'wave')
  return wave ? [...kids, ...listBoxes(b, wave.dataStart, wave.end)] : kids
}

function readTables(
  b: Uint8Array,
  stbl: Box
): Omit<SampleTables, 'timescale' | 'startOffset'> {
  const stsz = child(b, stbl, 'stsz')
  const stz2 = child(b, stbl, 'stz2')
  const stco = child(b, stbl, 'stco') ?? child(b, stbl, 'co64')
  const stsc = child(b, stbl, 'stsc')
  const stts = child(b, stbl, 'stts')

  let sampleCount = 0
  let sizes: (i: number) => number = () => 0
  if (stsz) {
    const uniform = u32(b, stsz.dataStart + 4)
    sampleCount = u32(b, stsz.dataStart + 8)
    const table = stsz.dataStart + 12
    sizes = uniform ? () => uniform : (i) => u32(b, table + i * 4)
  } else if (stz2) {
    const field = b[stz2.dataStart + 7]
    sampleCount = u32(b, stz2.dataStart + 8)
    const table = stz2.dataStart + 12
    sizes =
      field === 16
        ? (i) => u16(b, table + i * 2)
        : field === 8
          ? (i) => b[table + i]
          : (i) => (b[table + (i >> 1)] >> (i & 1 ? 0 : 4)) & 0xf
  }

  const chunkOffsets: number[] = []
  if (stco) {
    const wide = stco.type === 'co64'
    const n = u32(b, stco.dataStart + 4)
    for (let i = 0; i < n; i++) {
      chunkOffsets.push(
        wide
          ? u64(b, stco.dataStart + 8 + i * 8)
          : u32(b, stco.dataStart + 8 + i * 4)
      )
    }
  }
  const chunkRuns: SampleTables['chunkRuns'] = []
  if (stsc) {
    const n = u32(b, stsc.dataStart + 4)
    for (let i = 0; i < n; i++) {
      const at = stsc.dataStart + 8 + i * 12
      chunkRuns.push({ firstChunk: u32(b, at) - 1, samples: u32(b, at + 4) })
    }
  }
  const timeRuns: SampleTables['timeRuns'] = []
  if (stts) {
    const n = u32(b, stts.dataStart + 4)
    for (let i = 0; i < n; i++) {
      const at = stts.dataStart + 8 + i * 8
      timeRuns.push({ count: u32(b, at), delta: u32(b, at + 4) })
    }
  }
  return { sizes, sampleCount, chunkOffsets, chunkRuns, timeRuns }
}

/** The first sound track in `moov`, or null when there is none. */
function findAudio(b: Uint8Array): Mp4AudioInfo | null {
  const moov = listBoxes(b, 0, b.length)[0]
  if (!moov) return null
  const mvhd = child(b, moov, 'mvhd')
  const movieTimescale = mvhd
    ? u32(b, mvhd.dataStart + (b[mvhd.dataStart] === 1 ? 20 : 12))
    : 0

  const trexes = new Map<number, { duration: number; size: number }>()
  const mvex = child(b, moov, 'mvex')
  // A fragmented file's mdhd says 0; mehd has the whole length.
  const mehd = mvex && child(b, mvex, 'mehd')
  const fragmentDuration = mehd
    ? b[mehd.dataStart] === 1
      ? u64(b, mehd.dataStart + 4)
      : u32(b, mehd.dataStart + 4)
    : 0
  if (mvex) {
    for (const trex of listBoxes(b, mvex.dataStart, mvex.end)) {
      if (trex.type !== 'trex') continue
      trexes.set(u32(b, trex.dataStart + 4), {
        duration: u32(b, trex.dataStart + 12),
        size: u32(b, trex.dataStart + 16),
      })
    }
  }

  for (const trak of listBoxes(b, moov.dataStart, moov.end)) {
    if (trak.type !== 'trak') continue
    const tkhd = child(b, trak, 'tkhd')
    const mdia = child(b, trak, 'mdia')
    const hdlr = mdia && child(b, mdia, 'hdlr')
    const mdhd = mdia && child(b, mdia, 'mdhd')
    const minf = mdia && child(b, mdia, 'minf')
    const stbl = minf && child(b, minf, 'stbl')
    const stsd = stbl && child(b, stbl, 'stsd')
    if (!tkhd || !hdlr || !mdhd || !stbl || !stsd) continue
    if (fourCC(b, hdlr.dataStart + 8) !== 'soun') continue

    const v1 = b[mdhd.dataStart] === 1
    const timescale = u32(b, mdhd.dataStart + (v1 ? 20 : 12))
    const mediaDuration = v1
      ? u64(b, mdhd.dataStart + 24)
      : u32(b, mdhd.dataStart + 16)
    const trackId = u32(b, tkhd.dataStart + (b[tkhd.dataStart] === 1 ? 20 : 12))

    // stsd: version/flags(4) entry_count(4), then the first entry.
    const entry = listBoxes(b, stsd.dataStart + 8, stsd.end)[0]
    if (!entry) continue
    const version = u16(b, entry.dataStart + 8)
    let numberOfChannels = u16(b, entry.dataStart + 16)
    let sampleRate = u32(b, entry.dataStart + 24) / 65536
    if (version === 2) {
      sampleRate = new DataView(b.buffer, b.byteOffset).getFloat64(
        entry.dataStart + 32
      )
      numberOfChannels = u32(b, entry.dataStart + 40)
    }
    const kids = sampleEntryChildren(b, entry)
    let codec = entry.type.trim()
    let description: Uint8Array<ArrayBuffer> | undefined
    if (entry.type === 'mp4a' || entry.type === '.mp3') {
      const esds = kids.find((k) => k.type === 'esds')
      const parsed = esds
        ? readEsds(b, esds)
        : entry.type === '.mp3'
          ? { codec: 'mp3' }
          : null
      if (!parsed) continue
      codec = parsed.codec
      description = parsed.description
    } else if (entry.type === 'Opus') {
      const dops = kids.find((k) => k.type === 'dOps')
      if (!dops) continue
      codec = 'opus'
      description = opusHeadFromDops(b, dops)
      sampleRate = 48000
    } else if (entry.type === 'fLaC') {
      const dfla = kids.find((k) => k.type === 'dfLa')
      const flac = dfla && flacFromDfla(b, dfla)
      if (!flac) continue
      codec = 'flac'
      description = flac.description
      // MP4 caps the entry's rate at 65535 Hz; STREAMINFO has the real one.
      sampleRate = flac.info.sampleRate
      numberOfChannels = flac.info.channels
    }

    // An edit list's first entry says where play starts in the media; an
    // empty edit (media_time −1) delays it. AAC priming lives here.
    let startOffset = 0
    const edts = child(b, trak, 'edts')
    const elst = edts && child(b, edts, 'elst')
    if (elst) {
      const wide = b[elst.dataStart] === 1
      const count = u32(b, elst.dataStart + 4)
      let at = elst.dataStart + 8
      for (let i = 0; i < count; i++) {
        const segment = wide ? u64(b, at) : u32(b, at)
        const mediaTime = wide
          ? Number(new DataView(b.buffer, b.byteOffset).getBigInt64(at + 8))
          : i32(b, at + 4)
        at += wide ? 20 : 12
        if (mediaTime === -1) {
          if (movieTimescale)
            startOffset -= (segment * timescale) / movieTimescale
          continue
        }
        startOffset += mediaTime
        break
      }
    }

    return {
      trackId,
      codec,
      sampleRate: Math.round(sampleRate),
      numberOfChannels,
      description,
      duration:
        // mdhd counts the priming samples the edit list skips.
        timescale && mediaDuration
          ? (mediaDuration - Math.max(0, startOffset)) / timescale
          : movieTimescale && fragmentDuration
            ? fragmentDuration / movieTimescale
            : null,
      tables: { ...readTables(b, stbl), timescale, startOffset },
      defaults: trexes.get(trackId) ?? { duration: 0, size: 0 },
    }
  }
  return null
}

/** One sample's place in the file and its decode time. */
interface SamplePlace {
  offset: number
  size: number
  time: number
  duration: number
}

/** The samples `moov`'s tables list, in decode order. */
function* tableSamples(t: SampleTables): Generator<SamplePlace> {
  let sample = 0
  let run = 0
  let timeRun = 0
  let timeLeft = t.timeRuns[0]?.count ?? 0
  let time = 0
  for (
    let chunk = 0;
    chunk < t.chunkOffsets.length && sample < t.sampleCount;
    chunk++
  ) {
    while (
      run + 1 < t.chunkRuns.length &&
      t.chunkRuns[run + 1].firstChunk <= chunk
    )
      run++
    const perChunk = t.chunkRuns[run]?.samples ?? 0
    let offset = t.chunkOffsets[chunk]
    for (let i = 0; i < perChunk && sample < t.sampleCount; i++, sample++) {
      while (timeLeft === 0 && timeRun + 1 < t.timeRuns.length) {
        timeRun++
        timeLeft = t.timeRuns[timeRun].count
      }
      timeLeft--
      const size = t.sizes(sample)
      const duration = t.timeRuns[timeRun]?.delta ?? 0
      yield { offset, size, time, duration }
      offset += size
      time += duration
    }
  }
}

/** Samples of `trackId` in one `moof`, read from the box itself. */
function* fragmentSamples(
  moof: Uint8Array,
  moofStart: number,
  trackId: number,
  defaults: { duration: number; size: number },
  fallbackTime: number
): Generator<SamplePlace> {
  const root = listBoxes(moof, 0, moof.length)[0]
  if (!root) return
  for (const traf of listBoxes(moof, root.dataStart, root.end)) {
    if (traf.type !== 'traf') continue
    const tfhd = child(moof, traf, 'tfhd')
    if (!tfhd || u32(moof, tfhd.dataStart + 4) !== trackId) continue
    const flags = u32(moof, tfhd.dataStart) & 0xffffff
    let at = tfhd.dataStart + 8
    let base = moofStart
    if (flags & 0x01) {
      base = u64(moof, at)
      at += 8
    }
    if (flags & 0x02) at += 4
    let defaultDuration = defaults.duration
    let defaultSize = defaults.size
    if (flags & 0x08) {
      defaultDuration = u32(moof, at)
      at += 4
    }
    if (flags & 0x10) defaultSize = u32(moof, at)

    const tfdt = child(moof, traf, 'tfdt')
    let time = tfdt
      ? moof[tfdt.dataStart] === 1
        ? u64(moof, tfdt.dataStart + 4)
        : u32(moof, tfdt.dataStart + 4)
      : fallbackTime
    let next = base
    for (const trun of listBoxes(moof, traf.dataStart, traf.end)) {
      if (trun.type !== 'trun') continue
      const tf = u32(moof, trun.dataStart) & 0xffffff
      const count = u32(moof, trun.dataStart + 4)
      let p = trun.dataStart + 8
      let offset = next
      if (tf & 0x01) {
        offset = base + i32(moof, p)
        p += 4
      }
      if (tf & 0x04) p += 4
      for (let i = 0; i < count; i++) {
        let duration = defaultDuration
        let size = defaultSize
        if (tf & 0x100) {
          duration = u32(moof, p)
          p += 4
        }
        if (tf & 0x200) {
          size = u32(moof, p)
          p += 4
        }
        if (tf & 0x400) p += 4
        if (tf & 0x800) p += 4
        yield { offset, size, time, duration }
        offset += size
        time += duration
      }
      next = offset
    }
  }
}

/** Reads samples, merging neighbours into one ranged read. */
async function* readSamples(
  source: ByteSource,
  places: Iterable<SamplePlace>
): AsyncGenerator<{ place: SamplePlace; data: Uint8Array<ArrayBuffer> }> {
  let run: SamplePlace[] = []
  const flush = async function* () {
    if (!run.length) return
    const start = run[0].offset
    const last = run[run.length - 1]
    const bytes = await source.read(start, last.offset + last.size)
    for (const place of run) {
      yield {
        place,
        data: bytes.slice(
          place.offset - start,
          place.offset - start + place.size
        ),
      }
    }
    run = []
  }
  for (const place of places) {
    if (place.size <= 0 || place.offset + place.size > source.size) continue
    const last = run[run.length - 1]
    const joins =
      last &&
      last.offset + last.size === place.offset &&
      place.offset + place.size - run[0].offset <= MAX_RUN_BYTES
    if (!joins) yield* flush()
    run.push(place)
  }
  yield* flush()
}

/**
 * Opens the first sound track of an MP4/MOV. Null when the file has no
 * readable `moov` or no sound track.
 */
export async function openMp4Audio(
  source: ByteSource
): Promise<EncodedAudioTrack | null> {
  const top = await topBoxes(source)
  const moovBox = top.find((b) => b.type === 'moov')
  if (!moovBox || moovBox.end - moovBox.start > MAX_MOOV_BYTES) return null
  const moov = await source.read(moovBox.start, moovBox.end)
  const audio = findAudio(moov)
  if (!audio) return null
  const { tables, trackId, defaults } = audio
  const micros = (ticks: number) => Math.round((ticks * 1e6) / tables.timescale)
  const packet = (
    place: SamplePlace,
    data: Uint8Array<ArrayBuffer>
  ): AudioPacket => ({
    data,
    timestamp: micros(place.time - tables.startOffset),
    duration: micros(place.duration),
  })

  return {
    kind: 'encoded',
    container: 'mp4',
    codec: audio.codec,
    sampleRate: audio.sampleRate,
    numberOfChannels: audio.numberOfChannels,
    description: audio.description,
    duration: audio.duration,
    async *packets(): AsyncGenerator<AudioPacket> {
      let end = 0
      for await (const { place, data } of readSamples(
        source,
        tableSamples(tables)
      )) {
        end = place.time + place.duration
        yield packet(place, data)
      }
      for (const box of top) {
        if (box.type !== 'moof' || box.end - box.start > MAX_MOOF_BYTES)
          continue
        const moof = await source.read(box.start, box.end)
        const places = [
          ...fragmentSamples(moof, box.start, trackId, defaults, end),
        ]
        for await (const { place, data } of readSamples(source, places)) {
          end = place.time + place.duration
          yield packet(place, data)
        }
      }
    },
  }
}
