import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDepthMapStore, depthMapFromFeatureData, loadStoredDepthMap } from '../useDepthMap'

const png = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
const entry = (itemId: string) => ({ itemId, png, width: 256, height: 143, source: 'run' as const })

describe('createDepthMapStore', () => {
  it('returns the published map for its item and null for another', () => {
    const store = createDepthMapStore()
    store.publish(entry('a'))
    expect(store.get('a')?.width).toBe(256)
    expect(store.get('b')).toBeNull()
  })

  it('returns the same object until the map is replaced', () => {
    const store = createDepthMapStore()
    store.publish(entry('a'))
    expect(store.get('a')).toBe(store.get('a'))
  })

  it('keeps only the latest item: publishing another replaces the first', () => {
    const store = createDepthMapStore()
    store.publish(entry('a'))
    store.publish(entry('b'))
    expect(store.get('a')).toBeNull()
    expect(store.get('b')).not.toBeNull()
  })

  it('clear forgets the map, but not one that replaced it', () => {
    const store = createDepthMapStore()
    store.publish(entry('a'))
    store.publish(entry('b'))
    store.clear('a')
    expect(store.get('b')).not.toBeNull()
    store.clear('b')
    expect(store.get('b')).toBeNull()
  })

  it('tells listeners on publish and clear, and stops after unsubscribe', () => {
    const store = createDepthMapStore()
    const listener = vi.fn()
    const off = store.subscribe(listener)
    store.publish(entry('a'))
    store.clear('a')
    expect(listener).toHaveBeenCalledTimes(2)
    off()
    store.publish(entry('a'))
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('does not notify for a clear that changes nothing', () => {
    const store = createDepthMapStore()
    const listener = vi.fn()
    store.subscribe(listener)
    store.clear('a')
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('depthMapFromFeatureData', () => {
  it('reads the Parallax result', () => {
    const map = depthMapFromFeatureData('a', { flat: false, png, width: 256, height: 143, inferMs: 1, totalMs: 2 })
    expect(map).toEqual({ itemId: 'a', png, width: 256, height: 143, source: 'run' })
  })
  it('gives null for the flat outcome', () => {
    expect(depthMapFromFeatureData('a', { flat: true })).toBeNull()
  })
  it('gives null for anything else', () => {
    expect(depthMapFromFeatureData('a', undefined)).toBeNull()
    expect(depthMapFromFeatureData('a', { description: 'x' })).toBeNull()
    expect(depthMapFromFeatureData('a', { png: 'no', width: 1, height: 1 })).toBeNull()
    expect(depthMapFromFeatureData('a', { png, width: '1', height: 1 })).toBeNull()
  })
})

describe('loadStoredDepthMap', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('downloads the saved map and reads its size from the PNG', async () => {
    const close = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(png, { status: 200 })))
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 256, height: 143, close })))
    const map = await loadStoredDepthMap('a', { url: 'https://s3.test/depth/a.png?sig' })
    expect(map).toMatchObject({ itemId: 'a', width: 256, height: 143, source: 'saved' })
    expect(map?.png.size).toBe(3)
    expect(close).toHaveBeenCalled()
  })

  it('gives null when the download fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })))
    expect(await loadStoredDepthMap('a', { url: 'https://s3.test/x' })).toBeNull()
  })
})
