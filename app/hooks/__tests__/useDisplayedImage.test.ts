import { describe, expect, it, vi } from 'vitest'
import {
  captureDisplayedImage,
  createDisplayedImageStore,
  statusOf,
  type DisplayedImageReport,
} from '../useDisplayedImage'

const img = {} as HTMLImageElement
const report = (overrides: Partial<DisplayedImageReport> = {}): DisplayedImageReport => ({
  itemId: 'a',
  element: img,
  crossOrigin: true,
  loaded: true,
  ...overrides,
})

describe('statusOf', () => {
  it('is loading with nothing published, no element or not loaded', () => {
    expect(statusOf(null)).toBe('loading')
    expect(statusOf(report({ element: null }))).toBe('loading')
    expect(statusOf(report({ loaded: false }))).toBe('loading')
  })
  it('is readable for a loaded CORS image and blocked for a loaded plain one', () => {
    expect(statusOf(report())).toBe('readable')
    expect(statusOf(report({ crossOrigin: false }))).toBe('blocked')
  })
})

describe('createDisplayedImageStore', () => {
  it('starts empty and loading', () => {
    expect(createDisplayedImageStore().getSnapshot()).toEqual({ itemId: null, status: 'loading' })
  })

  it('follows the fallback: loading → readable, or loading → blocked', () => {
    const store = createDisplayedImageStore()
    store.publish(report({ loaded: false }))
    expect(store.getSnapshot().status).toBe('loading')
    store.publish(report())
    expect(store.getSnapshot()).toEqual({ itemId: 'a', status: 'readable' })
    store.publish(report({ crossOrigin: false, loaded: true }))
    expect(store.getSnapshot().status).toBe('blocked')
  })

  it('notifies only when the snapshot changes, and keeps its identity otherwise', () => {
    const store = createDisplayedImageStore()
    const listener = vi.fn()
    store.subscribe(listener)
    store.publish(report())
    const first = store.getSnapshot()
    store.publish(report())
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot()).toBe(first)
  })

  it('stops notifying after unsubscribe', () => {
    const store = createDisplayedImageStore()
    const listener = vi.fn()
    const off = store.subscribe(listener)
    off()
    store.publish(report())
    expect(listener).not.toHaveBeenCalled()
  })

  it('clear forgets the image only for the item that is still showing', () => {
    const store = createDisplayedImageStore()
    store.publish(report({ itemId: 'a' }))
    store.publish(report({ itemId: 'b' }))
    store.clear('a') // a newer image replaced it: nothing to clear
    expect(store.getSnapshot().itemId).toBe('b')
    store.clear('b')
    expect(store.getSnapshot()).toEqual({ itemId: null, status: 'loading' })
  })
})

describe('captureDisplayedImage', () => {
  it('returns null when nothing is published', async () => {
    expect(await captureDisplayedImage(createDisplayedImageStore(), 'a', 'x.jpg')).toBeNull()
  })
  it('returns null for another item', async () => {
    const store = createDisplayedImageStore()
    store.publish(report({ itemId: 'a' }))
    expect(await captureDisplayedImage(store, 'b', 'x.jpg')).toBeNull()
  })
  it('returns null while loading and when pixels are blocked (no canvas read attempted)', async () => {
    const store = createDisplayedImageStore()
    store.publish(report({ loaded: false }))
    expect(await captureDisplayedImage(store, 'a', 'x.jpg')).toBeNull()
    store.publish(report({ crossOrigin: false }))
    expect(await captureDisplayedImage(store, 'a', 'x.jpg')).toBeNull()
  })
})
