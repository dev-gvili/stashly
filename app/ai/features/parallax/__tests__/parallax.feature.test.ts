/**
 * Parallax feature tests: `runParallax` with the model stubbed, the button's
 * hint line, and that it never runs after an upload.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DepthResult } from '@/workers/depth.ai'
import type { AiFeatureRun } from '../../../feature'
import { parallaxFeature } from '../index'
import { modelProgress } from '../../../model-progress'
import { PARALLAX_FEATURE_ID, depthHint, runParallax, saveDepthMap, type ParallaxDeps } from '../run'

const image = (type = 'image/jpeg') => new File(['x'], 'photo.jpg', { type })

const estimated = (overrides: Partial<Extract<DepthResult, { status: 'estimated' }>> = {}): DepthResult => ({
  status: 'estimated',
  png: new Blob(['png'], { type: 'image/png' }),
  width: 256,
  height: 192,
  flat: false,
  timing: { decodeMs: 5, prepareMs: 8, inferMs: 346, encodeMs: 4 },
  totalMs: 410,
  ...overrides,
})

const saved: ParallaxDeps['save'] = async () => 'saved'
const colorBlob = new Blob(['webp'], { type: 'image/webp' })
const colorCopy: ParallaxDeps['colorCopy'] = async () => colorBlob
const record = vi.fn<ParallaxDeps['record']>(async () => {})

const run = (trigger: AiFeatureRun['trigger'] = 'manual'): AiFeatureRun => ({
  itemId: 'i1',
  file: image(),
  needsOcr: false,
  trigger,
  signal: new AbortController().signal,
  emitChunks: () => {},
})

describe('runParallax', () => {
  it('returns the depth map with its timings', async () => {
    const deps: ParallaxDeps = { estimate: vi.fn(async () => estimated()), save: saved, colorCopy, record }
    const result = await runParallax(run(), deps)
    expect(result.outcome).toBe('estimated')
    expect(result.data).toMatchObject({ flat: false, width: 256, height: 192, inferMs: 346, totalMs: 410 })
    expect((result.data as { png: Blob }).png.type).toBe('image/png')
  })

  it('saves the map under the item, with the run’s signal, and says so', async () => {
    const save = vi.fn<ParallaxDeps['save']>(async () => 'saved')
    const job = run()
    const result = await runParallax(job, { estimate: async () => estimated(), save, colorCopy, record })
    expect(save).toHaveBeenCalledWith('i1', { png: expect.any(Blob), color: colorBlob }, job.signal)
    expect(result.data).toMatchObject({ saved: 'saved' })
  })

  it('still returns the map when it could not be saved', async () => {
    const result = await runParallax(run(), { estimate: async () => estimated(), save: async () => 'failed', colorCopy, record })
    expect(result.outcome).toBe('estimated')
    expect(result.data).toMatchObject({ flat: false, saved: 'failed' })
  })

  it('saves the map without a colour copy when one can’t be made', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const save = vi.fn<ParallaxDeps['save']>(async () => 'saved')
    const result = await runParallax(run(), {
      estimate: async () => estimated(),
      save,
      colorCopy: async () => {
        throw new Error('no OffscreenCanvas')
      },
      record,
    })
    expect(save).toHaveBeenCalledWith('i1', { png: expect.any(Blob), color: null }, expect.anything())
    expect(result.data).toMatchObject({ saved: 'saved' })
  })

  it('saves nothing when the model finds no depth', async () => {
    const save = vi.fn<ParallaxDeps['save']>(async () => 'saved')
    await runParallax(run(), { estimate: async () => estimated({ flat: true }), save, colorCopy, record })
    expect(save).not.toHaveBeenCalled()
  })

  it('records a saved map with the objects it is in, and nothing otherwise', async () => {
    const recorded = async (deps: Partial<ParallaxDeps>) => {
      record.mockClear()
      await runParallax(run(), { estimate: async () => estimated(), save: saved, colorCopy, record, ...deps })
      return record.mock.calls.map(([itemId, keys]) => [itemId, keys])
    }
    expect(await recorded({})).toEqual([['i1', ['depth/i1.png', 'depth/i1.webp']]])
    expect(await recorded({ colorCopy: () => Promise.reject(new Error('no canvas')) })).toEqual([['i1', ['depth/i1.png']]])
    expect(await recorded({ save: async () => 'view-only' })).toEqual([])
    expect(await recorded({ save: async () => 'failed' })).toEqual([])
    expect(await recorded({ estimate: async () => estimated({ flat: true }) })).toEqual([])
  })

  it('runs ahead of background work for a button press only', async () => {
    const estimate = vi.fn(async () => estimated())
    await runParallax(run('manual'), { estimate, save: saved, colorCopy, record })
    await runParallax(run('upload'), { estimate, save: saved, colorCopy, record })
    expect(
      estimate.mock.calls.map((c) => ((c as unknown[])[1] as { priority?: string }).priority)
    ).toEqual(['interactive', 'background'])
  })

  it('says so, and returns no map, when the model finds no depth', async () => {
    const result = await runParallax(run(), { estimate: async () => estimated({ flat: true }), save: saved, colorCopy, record })
    expect(result).toEqual({ outcome: 'flat', data: { flat: true } })
  })

  it('skips, with the reason, in a browser that cannot run the model', async () => {
    const result = await runParallax(run(), {
      estimate: async () => ({ status: 'unavailable', reason: 'no-shader-f16' }),
      save: saved,
      colorCopy,
      record,
    })
    expect(result).toEqual({ outcome: 'skipped', data: { reason: 'no-shader-f16' } })
  })

  it('lets a model failure through, so the runner reports it', async () => {
    await expect(
      runParallax(run(), {
        estimate: async () => {
          throw new Error('device lost')
        },
        save: saved,
        colorCopy,
        record,
      })
    ).rejects.toThrow('device lost')
  })
})

describe('model download progress', () => {
  it('publishes progress under the feature id while the model downloads, then clears it', async () => {
    const seen: unknown[] = []
    const estimate: ParallaxDeps['estimate'] = async (_file, options) => {
      options?.onProgress?.({ status: 'progress', loaded: 10, total: 40, file: 'x' })
      seen.push(modelProgress.get(PARALLAX_FEATURE_ID))
      options?.onProgress?.({ status: 'initiate' })
      seen.push(modelProgress.get(PARALLAX_FEATURE_ID))
      return estimated()
    }
    await runParallax(run('manual'), { estimate, save: saved, colorCopy, record })
    expect(seen).toEqual([
      { loaded: 10, total: 40 },
      { loaded: 10, total: 40 },
    ])
    expect(modelProgress.get(PARALLAX_FEATURE_ID)).toBeNull()
  })

  it('clears the progress when the model fails', async () => {
    const estimate: ParallaxDeps['estimate'] = async (_file, options) => {
      options?.onProgress?.({ status: 'progress', loaded: 1, total: 4 })
      throw new Error('boom')
    }
    await expect(runParallax(run(), { estimate, save: saved, colorCopy, record })).rejects.toThrow('boom')
    expect(modelProgress.get(PARALLAX_FEATURE_ID)).toBeNull()
  })
})

describe('depthHint', () => {
  it('shows the total time', () => {
    expect(depthHint({ flat: false, width: 256, height: 192, totalMs: 410 })).toBe(
      'Depth map ready · 0.4 s'
    )
  })

  it('says when there was no depth', () => {
    expect(depthHint({ flat: true })).toBe('No depth found in this image.')
  })

  it('says whether the map was saved', () => {
    const d = { flat: false, width: 256, height: 192, totalMs: 1000 }
    expect(depthHint({ ...d, saved: 'saved' })).toBe('Depth map saved · 1.0 s')
    expect(depthHint({ ...d, saved: 'view-only' })).toBe('Depth map ready · 1.0 s · view only')
    expect(depthHint({ ...d, saved: 'failed' })).toBe('Depth map ready · 1.0 s · not saved')
  })

  it('shows nothing for data it does not know', () => {
    expect(depthHint(undefined)).toBeNull()
    expect(depthHint({ reason: 'no-webgpu' })).toBeNull()
  })
})

describe('parallaxFeature', () => {
  it('is a button for images only', () => {
    const target = (type: string) => ({ itemId: 'i', file: image(type), needsOcr: false })
    expect(parallaxFeature.manual?.label).toBe('Depth map')
    expect(parallaxFeature.appliesTo(target('image/png'))).toBe(true)
    expect(parallaxFeature.appliesTo(target('application/pdf'))).toBe(false)
  })

  it('is manual-only, so the indexing queue skips it', () => {
    expect(parallaxFeature.manualOnly).toBe(true)
  })

  it('declares the pinned model', () => {
    expect(parallaxFeature.models).toHaveLength(1)
    expect(parallaxFeature.models?.[0]?.variants[0]?.[0]?.revision).toMatch(/^[0-9a-f]{40}$/)
  })
})

describe('saveDepthMap', () => {
  const png = new Blob(['png'], { type: 'image/png' })
  const signal = () => new AbortController().signal

  function stubFetch(answers: Array<() => Response>) {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        const next = answers.shift()
        if (!next) throw new Error('unexpected fetch')
        return next()
      })
    )
    return calls
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const color = new Blob(['webp'], { type: 'image/webp' })
  const urls = { uploadUrl: 'https://s3.test/depth/i1.png?sig', colorUploadUrl: 'https://s3.test/depth/i1.webp?sig' }

  it('presigns, then PUTs the colour copy and then the PNG to S3, with no ACL header', async () => {
    const calls = stubFetch([
      () => Response.json(urls),
      () => new Response(null, { status: 200 }),
      () => new Response(null, { status: 200 }),
    ])
    expect(await saveDepthMap('i1', { png, color }, signal())).toBe('saved')
    expect(calls[0].url).toBe('/api/depth-map/i1?intent=presign')
    expect(calls[1].url).toBe(urls.colorUploadUrl)
    expect(calls[1].init).toMatchObject({ method: 'PUT', body: color, headers: { 'Content-Type': 'image/webp' } })
    expect(calls[2].url).toBe(urls.uploadUrl)
    expect(calls[2].init).toMatchObject({ method: 'PUT', body: png, headers: { 'Content-Type': 'image/png' } })
    for (const call of calls.slice(1)) expect(Object.keys(call.init?.headers ?? {})).not.toContain('x-amz-acl')
  })

  it('saves the map alone when there is no colour copy', async () => {
    const calls = stubFetch([() => Response.json(urls), () => new Response(null, { status: 200 })])
    expect(await saveDepthMap('i1', { png, color: null }, signal())).toBe('saved')
    expect(calls.map((c) => c.url)).toEqual(['/api/depth-map/i1?intent=presign', urls.uploadUrl])
  })

  it('is view-only, without retrying, when the server refuses with 403', async () => {
    const calls = stubFetch([() => Response.json({ error: 'no' }, { status: 403 })])
    expect(await saveDepthMap('i1', { png, color }, signal())).toBe('view-only')
    expect(calls).toHaveLength(1)
  })

  it('retries a failed upload, then reports it as not saved', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const presigned = () => Response.json(urls)
    const down = () => new Response(null, { status: 500 })
    const calls = stubFetch([presigned, down, presigned, down, presigned, down])
    const outcome = saveDepthMap('i1', { png, color: null }, signal())
    await vi.runAllTimersAsync()
    expect(await outcome).toBe('failed')
    expect(calls).toHaveLength(6)
  })
})
