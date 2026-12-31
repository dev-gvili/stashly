/**
 * Media metadata read from a local `File` before it is indexed: EXIF and bit
 * depth for images, dimensions for video, text and document info for PDFs and
 * markdown, the body of other text files, and ID3 tags for audio.
 *
 * Not thumbnail work: the indexing machine (`app/machines/indexing/`) is its
 * only user. It moved here from `thumbnail-pipeline.ts`.
 */
import { compute } from '@/utils/compute-worker'
import { isSvgFile } from '@/utils/svg-raster'
import { svgIntrinsicSize } from '@/utils/thumbnail-stages/svg'
import { getVideoMetadata } from '@/utils/video'
import {
  blobSource,
  readVideoContainer,
  type VideoContainerInfo,
} from '@/utils/video-container'
import { isMarkdownFile } from '@/utils/markdown'
import { MAX_INDEXED_TEXT_CHARS, isIndexableTextFile } from '@/utils/text-files'
import exifr from 'exifr'

/**
 * Bytes read before decoding, sized so the char cap is reachable even for
 * fully multi-byte content (UTF-8 tops out at 4 bytes/char). Slicing the File
 * first keeps a 50 MB stray artifact from being decoded in full just to throw
 * 99% of the string away.
 */
const MAX_TEXT_READ_BYTES = MAX_INDEXED_TEXT_CHARS * 4

/**
 * Everything `extractMediaMetadata` can read, flat, matching the
 * `save_media_metadata` form fields one to one (except `needsOcr`).
 */
export interface MediaMetadata {
  // image
  imageWidth?: number
  imageHeight?: number
  horizontalResolution?: number
  verticalResolution?: number
  bitDepth?: number
  cameraMake?: string
  cameraModel?: string
  iso?: number
  fNumber?: number
  exposureTime?: number
  focalLength?: number
  takenDateTime?: string
  latitude?: number
  longitude?: number
  // video
  videoWidth?: number
  videoHeight?: number
  duration?: number
  frameRate?: number
  videoCodec?: string
  videoContainer?: string
  videoFourCC?: string
  /** Bits per second: the file's overall average (video and audio together). */
  videoBitrate?: number
  videoAudioFormat?: string
  videoAudioChannels?: number
  videoAudioSampleRate?: number
  videoAudioBitDepth?: number
  /**
   * PDF with no extractable text layer. Client-only signal — never submitted
   * to the server — telling the caller an OCR pass is worth running after the
   * metadata POST has landed.
   */
  needsOcr?: boolean
  // document
  documentText?: string
  documentPageCount?: number
  // pdf document info
  pdfTitle?: string
  pdfAuthor?: string
  pdfSubject?: string
  pdfKeywords?: string
  pdfCreator?: string
  pdfProducer?: string
  pdfVersion?: string
  pdfLanguage?: string
  pdfIsEncrypted?: boolean
  pdfHasFormFields?: boolean
  pdfHasAnnotations?: boolean
  pdfHasSignatures?: boolean
  pdfPageWidth?: number
  pdfPageHeight?: number
  pdfDocCreatedAt?: string
  pdfDocModifiedAt?: string
  // markdown document info
  mdTitle?: string
  mdAuthor?: string
  mdDescription?: string
  mdTags?: string
  mdWordCount?: number
  mdReadingTime?: number
  mdHeadingCount?: number
  mdLinkCount?: number
  mdImageCount?: number
  mdCodeBlockCount?: number
  mdTaskCount?: number
  mdHasFrontmatter?: boolean
  mdDocCreatedAt?: string
  mdDocModifiedAt?: string
  // audio
  audioDuration?: number
  audioBitrate?: number
  audioTitle?: string
  audioArtist?: string
  audioAlbum?: string
  audioAlbumArtist?: string
  audioComposer?: string
  audioGenre?: string
  audioCopyright?: string
  audioYear?: number
  audioTrack?: number
  audioTrackCount?: number
  audioDisc?: number
  audioDiscCount?: number
}

// ── ID3v2 parser ─────────────────────────────────────────────────────────

function readSyncsafe(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  )
}

function decodeTextFrame(data: Uint8Array): string {
  if (data.length < 2) return ''
  const enc = data[0]
  let payload = data.slice(1)
  let end = payload.length
  if (enc === 1 || enc === 2) {
    while (end >= 2 && payload[end - 1] === 0 && payload[end - 2] === 0)
      end -= 2
  } else {
    while (end > 0 && payload[end - 1] === 0) end--
  }
  payload = payload.slice(0, end)
  if (enc === 0) return new TextDecoder('latin1').decode(payload)
  if (enc === 1) return new TextDecoder('utf-16').decode(payload)
  if (enc === 2) return new TextDecoder('utf-16be').decode(payload)
  return new TextDecoder('utf-8').decode(payload)
}

const ID3_GENRES = [
  'Blues',
  'Classic Rock',
  'Country',
  'Dance',
  'Disco',
  'Funk',
  'Grunge',
  'Hip-Hop',
  'Jazz',
  'Metal',
  'New Age',
  'Oldies',
  'Other',
  'Pop',
  'R&B',
  'Rap',
  'Reggae',
  'Rock',
  'Techno',
  'Industrial',
  'Alternative',
  'Ska',
  'Death Metal',
  'Pranks',
  'Soundtrack',
  'Euro-Techno',
  'Ambient',
  'Trip-Hop',
  'Vocal',
  'Jazz+Funk',
  'Fusion',
  'Trance',
  'Classical',
  'Instrumental',
  'Acid',
  'House',
  'Game',
  'Sound Clip',
  'Gospel',
  'Noise',
  'Alternative Rock',
  'Bass',
  'Soul',
  'Punk',
  'Space',
  'Meditative',
  'Instrumental Pop',
  'Instrumental Rock',
  'Ethnic',
  'Gothic',
  'Darkwave',
  'Techno-Industrial',
  'Electronic',
  'Pop-Folk',
  'Eurodance',
  'Dream',
  'Southern Rock',
  'Comedy',
  'Cult',
  'Gangsta',
  'Top 40',
  'Christian Rap',
  'Pop/Funk',
  'Jungle',
  'Native American',
  'Cabaret',
  'New Wave',
  'Psychedelic',
  'Rave',
  'Showtunes',
  'Trailer',
  'Lo-Fi',
  'Tribal',
  'Acid Punk',
  'Acid Jazz',
  'Polka',
  'Retro',
  'Musical',
  'Rock & Roll',
  'Hard Rock',
]

function parseId3Genre(raw: string): string | undefined {
  if (!raw) return undefined
  const m = raw.match(/^\((\d+)\)(.*)$/)
  if (m) {
    const refinement = m[2].trim()
    return refinement || ID3_GENRES[parseInt(m[1])] || raw
  }
  return raw || undefined
}

function parseId3TrackNum(raw: string): { num?: number; total?: number } {
  if (!raw) return {}
  const parts = raw.split('/')
  const num = parseInt(parts[0])
  const total = parts[1] !== undefined ? parseInt(parts[1]) : NaN
  return {
    num: isNaN(num) ? undefined : num,
    total: isNaN(total) ? undefined : total,
  }
}

function parseId3Year(raw: string): number | undefined {
  const m = raw?.match(/\d{4}/)
  return m ? parseInt(m[0]) : undefined
}

function parseId3Tags(
  bytes: Uint8Array,
  view: DataView,
  version: number
): Record<string, string> {
  const frames: Record<string, string> = {}
  const tagEnd = Math.min(10 + readSyncsafe(view, 6), bytes.length)
  const flags = bytes[5]
  let pos = 10

  // Skip extended header (ID3v2.3/4)
  if (version >= 3 && flags & 0x40) {
    pos += version === 4 ? readSyncsafe(view, pos) : 4 + view.getUint32(pos)
  }

  while (pos < tagEnd - 6) {
    if (version === 2) {
      const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2])
      const size =
        (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5]
      pos += 6
      if (id[0] === '\0' || size <= 0 || size > 1_000_000) break
      if (id[0] === 'T')
        frames[id] = decodeTextFrame(bytes.slice(pos, pos + size))
      pos += size
    } else {
      if (pos + 10 > tagEnd) break
      const id = String.fromCharCode(
        bytes[pos],
        bytes[pos + 1],
        bytes[pos + 2],
        bytes[pos + 3]
      )
      const size =
        version === 4 ? readSyncsafe(view, pos + 4) : view.getUint32(pos + 4)
      pos += 10
      if (id[0] === '\0' || size <= 0 || size > 1_000_000) break
      if (id[0] === 'T')
        frames[id] = decodeTextFrame(bytes.slice(pos, pos + size))
      pos += size
    }
  }
  return frames
}

function getAudioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(undefined)
      return
    }
    const el = document.createElement('audio')
    const url = URL.createObjectURL(file)
    el.src = url
    el.preload = 'metadata'
    const cleanup = () => URL.revokeObjectURL(url)
    el.addEventListener(
      'loadedmetadata',
      () => {
        cleanup()
        resolve(isFinite(el.duration) ? el.duration : undefined)
      },
      { once: true }
    )
    el.addEventListener(
      'error',
      () => {
        cleanup()
        resolve(undefined)
      },
      { once: true }
    )
    setTimeout(() => {
      cleanup()
      resolve(undefined)
    }, 10_000)
  })
}

async function extractAudioMetadata(
  file: File
): Promise<Partial<MediaMetadata>> {
  const [duration, id3] = await Promise.all([
    getAudioDuration(file),
    (async () => {
      const buf = await file.slice(0, 512 * 1024).arrayBuffer()
      const bytes = new Uint8Array(buf)
      const view = new DataView(buf)
      // Check "ID3" magic and version 2-4
      if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33)
        return null
      const ver = bytes[3]
      if (ver < 2 || ver > 4) return null
      return parseId3Tags(bytes, view, ver)
    })(),
  ])

  const meta: Partial<MediaMetadata> = {}

  if (duration !== undefined) {
    meta.audioDuration = Math.round(duration)
    meta.audioBitrate =
      duration > 0 ? Math.round((file.size * 8) / (duration * 1000)) : undefined
  }

  if (id3) {
    const f = (v2: string, v3: string) => id3[v3] || id3[v2] || undefined
    meta.audioTitle = f('TT2', 'TIT2')
    meta.audioArtist = f('TP1', 'TPE1')
    meta.audioAlbum = f('TAL', 'TALB')
    meta.audioAlbumArtist = f('TP2', 'TPE2')
    meta.audioComposer = f('TCM', 'TCOM')
    meta.audioCopyright = f('TCR', 'TCOP')
    meta.audioGenre = parseId3Genre(f('TCO', 'TCON') ?? '')

    meta.audioYear = parseId3Year(f('TYE', 'TDRC') ?? f('TYE', 'TYER') ?? '')

    const { num: track, total: trackCount } = parseId3TrackNum(
      f('TRK', 'TRCK') ?? ''
    )
    meta.audioTrack = track
    meta.audioTrackCount = trackCount

    const { num: disc, total: discCount } = parseId3TrackNum(
      f('TPA', 'TPOS') ?? ''
    )
    meta.audioDisc = disc
    meta.audioDiscCount = discCount
  }

  return meta
}

/**
 * Reads bits-per-channel from a raw image header for formats where EXIF omits
 * it. Handles PNG (IHDR chunk) and JPEG (SOF marker); returns undefined for
 * anything else. Only the first ~128 KB is read — SOF/IHDR always appear early.
 */
async function readImageBitDepth(file: File): Promise<number | undefined> {
  const buf = new Uint8Array(await file.slice(0, 131072).arrayBuffer())

  // PNG: 8-byte signature, then IHDR whose bit-depth byte sits at offset 24.
  const isPng =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  if (isPng) {
    const depth = buf[24]
    return depth > 0 ? depth : undefined
  }

  // JPEG: scan marker segments for a Start-Of-Frame (SOFn) — its first data
  // byte is the sample precision (bits per channel, almost always 8).
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8
  if (isJpeg) {
    let i = 2
    while (i + 1 < buf.length) {
      if (buf[i] !== 0xff) {
        i++
        continue
      }
      const marker = buf[i + 1]
      // Standalone markers (no length payload): padding + RSTn.
      if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd9)) {
        i += 2
        continue
      }
      const len = (buf[i + 2] << 8) | buf[i + 3]
      // SOF0–SOF15 except DHT (C4), JPG (C8), DAC (CC).
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      if (isSof) {
        const precision = buf[i + 4]
        return precision > 0 ? precision : undefined
      }
      i += 2 + len
    }
  }

  return undefined
}


/**
 * Combines what the browser measured with what the container header says.
 * The browser's size and length win (they are what plays); the header fills
 * in when the browser could not decode the file. The bit rate is the file's
 * overall average, computed from its size and length: headers rarely state one.
 *
 * @example
 * mergeVideoMetadata({ width: 1280, height: 720, duration: 100 }, null, 12_500_000)
 * // → { videoWidth: 1280, videoHeight: 720, duration: 100, videoBitrate: 1_000_000 }
 */
export function mergeVideoMetadata(
  browser: { width: number; height: number; duration: number } | null,
  container: VideoContainerInfo | null,
  fileSize: number
): MediaMetadata {
  const meta: MediaMetadata = {}
  const width = browser?.width || container?.width
  const height = browser?.height || container?.height
  // `duration` is Infinity for a recording with no length: not a duration.
  const duration = [browser?.duration, container?.duration].find(
    (d): d is number => d != null && Number.isFinite(d) && d > 0
  )
  if (width) meta.videoWidth = width
  if (height) meta.videoHeight = height
  if (duration != null) meta.duration = duration
  if (container) {
    if (container.frameRate) meta.frameRate = container.frameRate
    if (container.codec) meta.videoCodec = container.codec
    meta.videoContainer = container.container
    if (container.fourCC) meta.videoFourCC = container.fourCC
    if (container.audioFormat) meta.videoAudioFormat = container.audioFormat
    if (container.audioChannels) meta.videoAudioChannels = container.audioChannels
    if (container.audioSamplesPerSecond) {
      meta.videoAudioSampleRate = Math.round(container.audioSamplesPerSecond)
    }
    if (container.audioBitsPerSample) {
      meta.videoAudioBitDepth = container.audioBitsPerSample
    }
  }
  if (duration != null && fileSize > 0) {
    meta.videoBitrate = Math.round((fileSize * 8) / duration)
  }
  return meta
}

/**
 * The EXIF tags to read. One object for every photo, not one per call: exifr
 * keeps what it prepares for each options object it is given, about 4 KB, for as
 * long as the tab lives.
 */
const EXIF_OPTIONS = {
  pick: [
    'Make',
    'Model',
    'ISO',
    'FNumber',
    'ExposureTime',
    'FocalLength',
    'DateTimeOriginal',
    'XResolution',
    'YResolution',
    'ResolutionUnit',
    'BitsPerSample',
  ],
}

/**
 * Reads a file's metadata by type. Never throws for an unreadable field: a
 * missing value is simply absent.
 *
 * @returns The metadata; for a PDF with no text layer, `needsOcr` is set so the
 *   caller can run OCR after saving this.
 *
 * @example
 * const meta = await extractMediaMetadata(file)
 * await fetch('/api/items', { method: 'POST', body: buildMediaMetadataFormData(itemId, meta) })
 */
export async function extractMediaMetadata(file: File): Promise<MediaMetadata> {
  const meta: MediaMetadata = {}

  if (file.type.startsWith('image/')) {
    // createImageBitmap (the compute worker's decoder) rejects SVG, so an
    // SVG's size comes from resvg in the SVG worker instead.
    const dims = isSvgFile(file)
      ? await svgIntrinsicSize(file)
      : await compute({ kind: 'imageDimensions', file }).then((res) =>
          res.kind === 'imageDimensions' ? res.result : null
        )
    if (dims) {
      meta.imageWidth = dims.width
      meta.imageHeight = dims.height
    }
    const exif = await exifr.parse(file, EXIF_OPTIONS).catch(() => null)
    if (exif) {
      if (exif.Make) meta.cameraMake = exif.Make
      if (exif.Model) meta.cameraModel = exif.Model
      if (exif.ISO != null) meta.iso = exif.ISO
      if (exif.FNumber != null) meta.fNumber = exif.FNumber
      if (exif.ExposureTime != null) meta.exposureTime = exif.ExposureTime
      if (exif.FocalLength != null) meta.focalLength = exif.FocalLength
      if (exif.DateTimeOriginal)
        meta.takenDateTime = new Date(exif.DateTimeOriginal).toISOString()
      // DPI: EXIF stores X/YResolution with a unit (2 = inches, 3 = cm).
      // Normalize to dots-per-inch so the stored value is always DPI.
      const toDpi = (v: unknown) => {
        const n = typeof v === 'number' ? v : Number(v)
        if (!Number.isFinite(n) || n <= 0) return undefined
        return Math.round(exif.ResolutionUnit === 3 ? n * 2.54 : n)
      }
      const hRes = toDpi(exif.XResolution)
      const vRes = toDpi(exif.YResolution)
      if (hRes != null) meta.horizontalResolution = hRes
      if (vRes != null) meta.verticalResolution = vRes
      // BitsPerSample is per-channel; EXIF reports it as an array (one entry
      // per component). Take the first — all channels share the same depth.
      const bps = Array.isArray(exif.BitsPerSample)
        ? exif.BitsPerSample[0]
        : exif.BitsPerSample
      if (typeof bps === 'number' && bps > 0) meta.bitDepth = bps
    }
    // EXIF BitsPerSample is usually absent on JPEG and never present on PNG
    // (bit depth lives in the IHDR chunk). Fall back to a raw header read.
    if (meta.bitDepth == null) {
      const depth = await readImageBitDepth(file).catch(() => undefined)
      if (depth != null) meta.bitDepth = depth
    }
    const gps = await exifr.gps(file).catch(() => null)
    if (gps) {
      meta.latitude = gps.latitude
      meta.longitude = gps.longitude
    }
  } else if (file.type.startsWith('video/')) {
    // The browser measures size and length; the container header says the
    // rest. Neither depends on the other, and a file the browser can't decode
    // (HEVC, say) still has a readable header.
    const [browser, container] = await Promise.all([
      getVideoMetadata(file),
      readVideoContainer(blobSource(file)).catch(() => null),
    ])
    Object.assign(meta, mergeVideoMetadata(browser, container, file.size))
  } else if (file.type === 'application/pdf') {
    // The compute worker serializes PDF ops internally (MAX_CONCURRENT = 1),
    // so firing both just queues them back to back.
    const [textRes, metaRes] = await Promise.all([
      compute({ kind: 'pdfText', file }),
      compute({ kind: 'pdfMeta', file }),
    ])
    if (textRes.kind === 'pdfText' && textRes.result) {
      if (textRes.result.text) meta.documentText = textRes.result.text
      meta.documentPageCount = textRes.result.pageCount
    }

    // A PDF with no text layer needs OCR, but that runs *after* this returns
    // — see `streamOcrPdf` in `@/utils/thumbnail-ocr`, which `ocr.machine`
    // (`app/machines/indexing/`) drives from its `transcribing` state. Doing it
    // inline here would hold the metadata POST for the length of the whole OCR
    // run (minutes), so the item's facet, page count and thumbnail would all
    // wait on it, and closing the tab would lose the lot. The flag tells the
    // caller a second pass is worth attempting.
    meta.needsOcr = !meta.documentText
    if (metaRes.kind === 'pdfMeta' && metaRes.result) {
      const m = metaRes.result
      meta.documentPageCount ??= m.pageCount
      meta.pdfTitle = m.title
      meta.pdfAuthor = m.author
      meta.pdfSubject = m.subject
      meta.pdfKeywords = m.keywords
      meta.pdfCreator = m.creator
      meta.pdfProducer = m.producer
      meta.pdfVersion = m.pdfVersion
      meta.pdfLanguage = m.language
      meta.pdfIsEncrypted = m.isEncrypted
      meta.pdfHasFormFields = m.hasFormFields
      meta.pdfHasAnnotations = m.hasAnnotations
      meta.pdfHasSignatures = m.hasSignatures
      meta.pdfPageWidth = m.pageWidth
      meta.pdfPageHeight = m.pageHeight
      meta.pdfDocCreatedAt = m.docCreatedAt
      meta.pdfDocModifiedAt = m.docModifiedAt
    }
  } else if (isMarkdownFile(file)) {
    const res = await compute({ kind: 'mdMeta', file })
    if (res.kind === 'mdMeta' && res.result) {
      const m = res.result
      // Body text feeds the same search-indexing path PDFs use.
      if (m.text) meta.documentText = m.text
      meta.mdTitle = m.title
      meta.mdAuthor = m.author
      meta.mdDescription = m.description
      meta.mdTags = m.tags
      meta.mdWordCount = m.wordCount
      meta.mdReadingTime = m.readingTime
      meta.mdHeadingCount = m.headingCount
      meta.mdLinkCount = m.linkCount
      meta.mdImageCount = m.imageCount
      meta.mdCodeBlockCount = m.codeBlockCount
      meta.mdTaskCount = m.taskCount
      meta.mdHasFrontmatter = m.hasFrontmatter
      meta.mdDocCreatedAt = m.docCreatedAt
      meta.mdDocModifiedAt = m.docModifiedAt
    }
  } else if (isIndexableTextFile(file)) {
    // Everything else made of text — source, config, data, plain .txt. No
    // worker hop: markdown goes through `mdMeta` because it *parses*
    // (frontmatter, headings, counts), while these have no structure to
    // extract and only need their bytes decoded, which `File.text()` does off
    // the main thread already.
    //
    // Without this branch the chain fell through to the audio/image/video
    // cases, none of which match, so `documentText` stayed undefined and
    // `save_media_metadata` wrote no `Search` row at all — the whole reason
    // code files were unfindable by content.
    try {
      const raw = await file.slice(0, MAX_TEXT_READ_BYTES).text()
      const body =
        raw.length > MAX_INDEXED_TEXT_CHARS ? raw.slice(0, MAX_INDEXED_TEXT_CHARS) : raw
      if (body.trim()) meta.documentText = body
    } catch (err) {
      // An unreadable body must not sink the rest of the metadata POST — the
      // item still gets its facets, size and thumbnail, just no index entry.
      console.error('[media-metadata] text body read failed', err)
    }
  } else if (file.type.startsWith('audio/')) {
    const audioMetadata = await extractAudioMetadata(file)
    meta.audioAlbum = audioMetadata.audioAlbum
    meta.audioAlbumArtist = audioMetadata.audioAlbumArtist
    meta.audioArtist = audioMetadata.audioArtist
    meta.audioBitrate = audioMetadata.audioBitrate
    meta.audioComposer = audioMetadata.audioComposer
    meta.audioCopyright = audioMetadata.audioCopyright
    meta.audioDisc = audioMetadata.audioDisc
    meta.audioDiscCount = audioMetadata.audioDiscCount
    meta.audioDuration = audioMetadata.audioDuration
    meta.audioGenre = audioMetadata.audioGenre
    meta.audioTitle = audioMetadata.audioTitle
    meta.audioTrack = audioMetadata.audioTrack
    meta.audioTrackCount = audioMetadata.audioTrackCount
    meta.audioYear = audioMetadata.audioYear
  }

  return meta
}

/**
 * The `save_media_metadata` form for `POST /api/items`, without the client-only
 * keys and without empty values.
 *
 * @example
 * buildMediaMetadataFormData('item_1', { imageWidth: 800, needsOcr: false })
 * // → FormData { intent: 'save_media_metadata', itemId: 'item_1', imageWidth: '800' }
 */
export function buildMediaMetadataFormData(
  itemId: string,
  meta: MediaMetadata
): FormData {
  const fd = new FormData()
  fd.append('intent', 'save_media_metadata')
  fd.append('itemId', itemId)
  for (const [k, v] of Object.entries(meta)) {
    // Client-only signals that drive the caller's next step and have no
    // server-side field. Zod would strip them anyway, but sending them
    // invites confusion the first time someone reads the request payload.
    if (CLIENT_ONLY_META_KEYS.has(k)) continue
    if (v != null) fd.append(k, String(v))
  }
  return fd
}

/**
 * Whether `buildMediaMetadataFormData` would carry anything beyond `intent`
 * and `itemId`. A zip or an unknown binary reads as `{}`, and posting that
 * writes nothing on the server.
 *
 * @example
 * hasMetadataToSave({ needsOcr: false }) // → false
 * hasMetadataToSave({ imageWidth: 800 }) // → true
 */
export function hasMetadataToSave(meta: MediaMetadata): boolean {
  return Object.entries(meta).some(
    ([k, v]) => !CLIENT_ONLY_META_KEYS.has(k) && v != null
  )
}

/** Keys of `MediaMetadata` that must never reach `save_media_metadata`. */
const CLIENT_ONLY_META_KEYS: ReadonlySet<string> = new Set(['needsOcr'])
