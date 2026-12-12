/**
 * `openRangedSource` reads a stored object whose size the browser doesn't
 * know (Earmark's button run). These run against a real local HTTP server
 * that honours `Range` the way S3 and Tigris do, with a real recording.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { streamAudioWindows } from '@/ai/features/earmark/audio-stream'
import {
  shortFloat32,
  SOURCE_REFRESH_MS,
  sourceIsStale,
} from '@/ai/features/earmark/api'
import {
  blobSource,
  contentRangeTotal,
  openRangedSource,
} from '../video-container'

const wav = readFileSync(
  join(__dirname, 'fixtures', 'audio', 'gong-silence-applause-8k-u8.wav')
)

let server: Server
let base = ''
let ranges: string[] = []
/** Tokens the server still honours under `/signed/<token>`, like signed URLs before they expire. */
const signed = new Set<string>()

beforeAll(async () => {
  server = createServer((req, res) => {
    const range = req.headers.range
    ranges.push(range ?? '(none)')
    const token = /^\/signed\/(\w+)$/.exec(req.url ?? '')?.[1]
    if (token !== undefined && !signed.has(token)) {
      res.writeHead(403)
      res.end()
      return
    }
    if (req.url === '/no-range' || !range) {
      res.writeHead(200, { 'content-length': wav.length })
      res.end(wav)
      return
    }
    if (req.url === '/no-total') {
      res.writeHead(206, { 'content-length': 4 })
      res.end(wav.subarray(0, 4))
      return
    }
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range)!
    const end = Math.min(Number(to), wav.length - 1)
    const slice = wav.subarray(Number(from), end + 1)
    res.writeHead(206, {
      'content-length': slice.length,
      'content-range': `bytes ${from}-${end}/${wav.length}`,
    })
    res.end(slice)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

async function starts(source: Parameters<typeof streamAudioWindows>[0]) {
  const windows = []
  for await (const window of streamAudioWindows(source)) windows.push(window)
  return windows
}

describe('contentRangeTotal', () => {
  it('reads the size after the slash', () => {
    expect(contentRangeTotal('bytes 0-1023/342276')).toBe(342276)
    expect(contentRangeTotal(' bytes 100-199/1000 ')).toBe(1000)
  })

  it('gives null for an unknown size or no header', () => {
    expect(contentRangeTotal('bytes 0-1023/*')).toBeNull()
    expect(contentRangeTotal('')).toBeNull()
    expect(contentRangeTotal(null)).toBeNull()
  })
})

describe('openRangedSource', () => {
  it('learns the size from the first range and keeps it as the head', async () => {
    ranges = []
    const source = await openRangedSource(`${base}/sound.wav`, 1024)
    expect(source.size).toBe(wav.length)
    expect(ranges).toEqual(['bytes=0-1023'])
    expect(Array.from(await source.read(0, 44))).toEqual(
      Array.from(wav.subarray(0, 44))
    )
    expect(ranges).toHaveLength(1)
  })

  it('streams the same windows as the file in memory', async () => {
    const fromServer = await starts(
      await openRangedSource(`${base}/sound.wav`, 4096)
    )
    const fromMemory = await starts(blobSource(new Blob([wav])))
    expect(fromServer.map((w) => w.start)).toEqual(
      fromMemory.map((w) => w.start)
    )
    fromServer.forEach((w, i) =>
      expect(w.samples).toEqual(fromMemory[i]!.samples)
    )
  })

  it('takes a whole-object answer as the head when Range is ignored', async () => {
    ranges = []
    const source = await openRangedSource(`${base}/no-range`, 1024)
    expect(source.size).toBe(wav.length)
    expect(Array.from(await source.read(wav.length - 10, wav.length))).toEqual(
      Array.from(wav.subarray(-10))
    )
    expect(ranges).toHaveLength(1)
  })

  it('refuses a partial answer that does not say the size', async () => {
    await expect(openRangedSource(`${base}/no-total`, 4)).rejects.toThrow(
      'range read gave no object size'
    )
  })
})

describe('a stored file read past its signed URL', () => {
  async function readAcrossExpiry(swap: boolean) {
    signed.clear()
    signed.add('first')
    const url = { current: `${base}/signed/first` }
    const windows = []
    for await (const window of streamAudioWindows(
      await openRangedSource(() => url.current, 1024)
    )) {
      windows.push(window)
      if (windows.length === 2) {
        // The first URL expires; a later batch brings a fresh one.
        signed.delete('first')
        if (swap) {
          signed.add('second')
          url.current = `${base}/signed/second`
        }
      }
    }
    return windows
  }

  it('finishes with the fresh URL, reading the same windows as from memory', async () => {
    const fromMemory = await starts(blobSource(new Blob([wav])))
    const windows = await readAcrossExpiry(true)
    expect(windows.map((w) => w.start)).toEqual(fromMemory.map((w) => w.start))
    windows.forEach((w, i) => expect(w.samples).toEqual(fromMemory[i]!.samples))
  })

  it('fails on the expired URL when nothing swaps it', async () => {
    await expect(readAcrossExpiry(false)).rejects.toThrow(
      'range read failed: 403'
    )
  })
})

describe('sourceIsStale', () => {
  it('asks for a fresh URL once it is five minutes old, and never for a blob', () => {
    const url = { kind: 'url' } as const
    expect(sourceIsStale(url, 0, SOURCE_REFRESH_MS - 1)).toBe(false)
    expect(sourceIsStale(url, 0, SOURCE_REFRESH_MS)).toBe(true)
    expect(sourceIsStale({ kind: 'blob' }, 0, 60 * 60_000)).toBe(false)
    // Well inside the 10 minutes `download_urls` signs for.
    expect(SOURCE_REFRESH_MS).toBeLessThanOrEqual(5 * 60_000)
  })
})

describe('shortFloat32', () => {
  it('brings every float32 of a real recording back exactly, in fewer characters', async () => {
    const values = (
      await starts(blobSource(new Blob([wav])))
    )[0]!.samples.subarray(0, 20_000)
    let longChars = 0
    let shortChars = 0
    for (const value of values) {
      const short = shortFloat32(value)
      expect(Math.fround(short)).toBe(value)
      longChars += JSON.stringify(value).length
      shortChars += JSON.stringify(short).length
    }
    expect(shortChars).toBeLessThan(longChars * 0.75)
  })
})
