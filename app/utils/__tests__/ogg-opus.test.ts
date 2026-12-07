import { describe, expect, it } from 'vitest'
import { muxOggOpus, oggCrc } from '../ogg-opus'

/** Reads an Ogg stream back into pages (RFC 3533), checking each page's CRC. */
function readPages(bytes: Uint8Array) {
  const pages: { flags: number; granule: bigint; sequence: number; packets: Uint8Array[] }[] = []
  let p = 0
  while (p < bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + p)
    expect(new TextDecoder().decode(bytes.subarray(p, p + 4))).toBe('OggS')
    const segments = bytes[p + 26]
    const lacing = Array.from(bytes.subarray(p + 27, p + 27 + segments))
    const length = 27 + segments + lacing.reduce((a, b) => a + b, 0)
    const copy = bytes.slice(p, p + length)
    const stored = new DataView(copy.buffer).getUint32(22, true)
    copy.fill(0, 22, 26)
    expect(oggCrc(copy)).toBe(stored)
    const packets: Uint8Array[] = []
    let offset = p + 27 + segments
    let current: number[] = []
    for (const l of lacing) {
      current.push(...bytes.subarray(offset, offset + l))
      offset += l
      if (l < 255) {
        packets.push(Uint8Array.from(current))
        current = []
      }
    }
    pages.push({ flags: bytes[p + 5], granule: view.getBigInt64(6, true), sequence: view.getUint32(18, true), packets })
    p += length
  }
  return pages
}

describe('oggCrc', () => {
  it('is CRC-32 with polynomial 0x04c11db7, initial 0 and no reflection', () => {
    expect(oggCrc(new TextEncoder().encode('123456789'))).toBe(0x89a1897f)
  })
})

describe('muxOggOpus', () => {
  const packet = (n: number, size: number) => ({ data: new Uint8Array(size).fill(n % 256), samples: 960 })
  const packets = Array.from({ length: 120 }, (_, i) => packet(i, i === 7 ? 300 : 40))
  const bytes = muxOggOpus(packets, { inputSampleRate: 44_100, preSkip: 312 }, 120 * 960 - 500)
  const pages = readPages(bytes)

  it('starts with OpusHead and OpusTags on their own pages', () => {
    expect(pages[0].flags).toBe(0x02)
    const head = pages[0].packets[0]
    expect(new TextDecoder().decode(head.subarray(0, 8))).toBe('OpusHead')
    expect(head[9]).toBe(1)
    expect(new DataView(head.buffer).getUint16(10, true)).toBe(312)
    expect(new DataView(head.buffer).getUint32(12, true)).toBe(44_100)
    expect(new TextDecoder().decode(pages[1].packets[0].subarray(0, 8))).toBe('OpusTags')
    expect(pages[0].granule).toBe(0n)
    expect(pages[1].granule).toBe(0n)
  })

  it('carries every packet intact, a 300-byte one across lacing values', () => {
    const audio = pages.slice(2).flatMap((p) => p.packets)
    expect(audio).toHaveLength(120)
    expect(audio[7]).toEqual(packets[7].data)
    expect(audio[119]).toEqual(packets[119].data)
  })

  it('counts granules in 48 kHz samples from the pre-skip and trims the last page to the real end', () => {
    expect(pages.map((p) => p.sequence)).toEqual([0, 1, 2, 3, 4])
    expect(pages[2].granule).toBe(BigInt(312 + 50 * 960))
    expect(pages[3].granule).toBe(BigInt(312 + 100 * 960))
    expect(pages[4].granule).toBe(BigInt(312 + 120 * 960 - 500))
    expect(pages[4].flags).toBe(0x04)
  })
})
