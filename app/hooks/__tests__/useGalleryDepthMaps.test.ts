import { describe, expect, it, vi } from 'vitest'
import { createGalleryDepthStore } from '../useGalleryDepthMaps'

const urls = (id: string) => ({ depth: `https://s3.test/depth/${id}.png`, color: `https://s3.test/depth/${id}.webp` })

describe('createGalleryDepthStore', () => {
  it('returns an item’s sources, or null for an item without a map', () => {
    const store = createGalleryDepthStore()
    store.set({ a: urls('a') })
    expect(store.get('a')).toEqual(urls('a'))
    expect(store.get('b')).toBeNull()
  })

  it('returns the same object until a new set, as useSyncExternalStore needs', () => {
    const store = createGalleryDepthStore()
    store.set({ a: urls('a') })
    expect(store.get('a')).toBe(store.get('a'))
  })

  it('replaces every entry on set: a new loader run lists the maps afresh', () => {
    const store = createGalleryDepthStore()
    store.set({ a: urls('a') })
    store.set({ b: urls('b') })
    expect(store.get('a')).toBeNull()
    expect(store.get('b')).not.toBeNull()
  })

  it('tells listeners on set, and stops after unsubscribe', () => {
    const store = createGalleryDepthStore()
    const listener = vi.fn()
    const off = store.subscribe(listener)
    store.set({})
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    store.set({})
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
