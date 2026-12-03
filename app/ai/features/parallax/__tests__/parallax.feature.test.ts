/**
 * Parallax feature tests: `runParallax` with the model stubbed, the button's
 * hint line, and that it never runs after an upload.
 */
import { describe, expect, it, vi } from 'vitest'
import type { DepthResult } from '@/workers/depth.ai'
import type { AiFeatureRun } from '../../../feature'
import { parallaxFeature } from '../index'
import { modelProgress } from '../../../model-progress'
import { PARALLAX_FEATURE_ID, depthHint, runParallax, type ParallaxDeps } from '../run'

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
    const deps: ParallaxDeps = { estimate: vi.fn(async () => estimated()) }
    const result = await runParallax(run(), deps)
    expect(result.outcome).toBe('estimated')
    expect(result.data).toMatchObject({ flat: false, width: 256, height: 192, inferMs: 346, totalMs: 410 })
    expect((result.data as { png: Blob }).png.type).toBe('image/png')
  })

  it('runs ahead of background work for a button press only', async () => {
    const estimate = vi.fn(async () => estimated())
    await runParallax(run('manual'), { estimate })
    await runParallax(run('upload'), { estimate })
    expect(
      estimate.mock.calls.map((c) => ((c as unknown[])[1] as { priority?: string }).priority)
    ).toEqual(['interactive', 'background'])
  })

  it('says so, and returns no map, when the model finds no depth', async () => {
    const result = await runParallax(run(), { estimate: async () => estimated({ flat: true }) })
    expect(result).toEqual({ outcome: 'flat', data: { flat: true } })
  })

  it('skips, with the reason, in a browser that cannot run the model', async () => {
    const result = await runParallax(run(), {
      estimate: async () => ({ status: 'unavailable', reason: 'no-shader-f16' }),
    })
    expect(result).toEqual({ outcome: 'skipped', data: { reason: 'no-shader-f16' } })
  })

  it('lets a model failure through, so the runner reports it', async () => {
    await expect(
      runParallax(run(), {
        estimate: async () => {
          throw new Error('device lost')
        },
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
    await runParallax(run('manual'), { estimate })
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
    await expect(runParallax(run(), { estimate })).rejects.toThrow('boom')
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
    expect(parallaxFeature.models?.[0]?.revision).toMatch(/^[0-9a-f]{40}$/)
  })
})
