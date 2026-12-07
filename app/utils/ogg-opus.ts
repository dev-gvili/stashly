/**
 * An Ogg Opus muxer (RFC 7845 over RFC 3533), pure: Opus packets from
 * WebCodecs' `AudioEncoder` in, an `.ogg` file out. WebCodecs gives raw
 * packets with no container, and the app has no muxer.
 *
 * Granule positions count 48 kHz samples, as Opus always does, starting at
 * `preSkip` so players drop the encoder's look-ahead.
 */

/** One encoded Opus packet and how many 48 kHz samples it decodes to. */
export interface OpusPacket {
  data: Uint8Array
  samples: number
}

export interface OggOpusOptions {
  channels?: number
  /** The rate the audio was recorded at, informational (playback is always 48 kHz). */
  inputSampleRate: number
  /** Samples the decoder drops at the start (the encoder's look-ahead). */
  preSkip: number
  /** Encoder name written in OpusTags. */
  vendor?: string
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let r = i << 24
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
    table[i] = r >>> 0
  }
  return table
})()

/** Ogg's CRC-32 (polynomial 0x04c11db7, no reflection, initial 0). */
export function oggCrc(bytes: Uint8Array): number {
  let crc = 0
  for (const b of bytes) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff]) >>> 0
  return crc
}

function opusHead({ channels = 1, inputSampleRate, preSkip }: OggOpusOptions): Uint8Array {
  const head = new Uint8Array(19)
  const view = new DataView(head.buffer)
  head.set(new TextEncoder().encode('OpusHead'))
  head[8] = 1
  head[9] = channels
  view.setUint16(10, preSkip, true)
  view.setUint32(12, inputSampleRate, true)
  view.setInt16(16, 0, true)
  head[18] = 0
  return head
}

function opusTags(vendor: string): Uint8Array {
  const v = new TextEncoder().encode(vendor)
  const tags = new Uint8Array(8 + 4 + v.length + 4)
  const view = new DataView(tags.buffer)
  tags.set(new TextEncoder().encode('OpusTags'))
  view.setUint32(8, v.length, true)
  tags.set(v, 12)
  view.setUint32(12 + v.length, 0, true)
  return tags
}

/** One page holding whole packets (each under 255 lacing values). */
function page(packets: Uint8Array[], granule: bigint, serial: number, sequence: number, flags: number): Uint8Array {
  const lacing: number[] = []
  for (const p of packets) {
    let n = p.length
    while (n >= 255) {
      lacing.push(255)
      n -= 255
    }
    lacing.push(n)
  }
  if (lacing.length > 255) throw new Error('Ogg page holds at most 255 lacing values')
  const bodyLength = packets.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(27 + lacing.length + bodyLength)
  const view = new DataView(out.buffer)
  out.set(new TextEncoder().encode('OggS'))
  out[4] = 0
  out[5] = flags
  view.setBigInt64(6, granule, true)
  view.setUint32(14, serial, true)
  view.setUint32(18, sequence, true)
  out[26] = lacing.length
  out.set(lacing, 27)
  let offset = 27 + lacing.length
  for (const p of packets) {
    out.set(p, offset)
    offset += p.length
  }
  view.setUint32(22, oggCrc(out), true)
  return out
}

/** About one second of audio per page at 20 ms packets. */
const PACKETS_PER_PAGE = 50

/**
 * The whole `.ogg` file. `totalSamples` (48 kHz, before pre-skip is added)
 * trims the end: the last page's granule says where real audio stops.
 */
export function muxOggOpus(
  packets: OpusPacket[],
  options: OggOpusOptions,
  totalSamples?: number,
  serial = 0x45434830
): Uint8Array<ArrayBuffer> {
  const pages: Uint8Array[] = []
  let sequence = 0
  pages.push(page([opusHead(options)], 0n, serial, sequence++, 0x02))
  pages.push(page([opusTags(options.vendor ?? 'Stashly Echo')], 0n, serial, sequence++, 0))
  let granule = BigInt(options.preSkip)
  const end = totalSamples === undefined ? null : BigInt(options.preSkip + totalSamples)
  for (let i = 0; i < packets.length; i += PACKETS_PER_PAGE) {
    const batch = packets.slice(i, i + PACKETS_PER_PAGE)
    for (const p of batch) granule += BigInt(p.samples)
    const last = i + PACKETS_PER_PAGE >= packets.length
    const g = last && end !== null && end < granule ? end : granule
    pages.push(page(batch.map((p) => p.data), g, serial, sequence++, last ? 0x04 : 0))
  }
  if (packets.length === 0) pages.push(page([], BigInt(options.preSkip), serial, sequence++, 0x04))
  const out = new Uint8Array(pages.reduce((a, p) => a + p.length, 0))
  let offset = 0
  for (const p of pages) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}
