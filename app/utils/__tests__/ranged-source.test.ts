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
import { shortFloat32 } from '@/ai/features/earmark/api'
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

beforeAll(async () => {
  server = createServer((req, res) => {
    const range = req.headers.range
    ranges.push(range ?? '(none)')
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
