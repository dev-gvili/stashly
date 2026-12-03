import { describe, expect, it, vi } from 'vitest'
import { createModelProgressStore, downloadHint, parseDownloadProgress } from '../model-progress'

describe('parseDownloadProgress', () => {
  it('reads a progress message', () => {
    expect(parseDownloadProgress({ status: 'progress', loaded: 50, total: 200, file: 'x' })).toEqual({
      loaded: 50,
      total: 200,
    })
  })

  it('ignores other statuses and shapes', () => {
    expect(parseDownloadProgress({ status: 'done', loaded: 1, total: 1 })).toBeNull()
    expect(parseDownloadProgress({ status: 'initiate' })).toBeNull()
    expect(parseDownloadProgress(null)).toBeNull()
    expect(parseDownloadProgress('progress')).toBeNull()
  })

  it('refuses numbers that cannot be a progress', () => {
    for (const bad of [
      { loaded: -1, total: 10 },
      { loaded: 1, total: 0 },
      { loaded: Number.NaN, total: 10 },
      { loaded: 1, total: Infinity },
      { loaded: '1', total: 10 },
    ]) {
      expect(parseDownloadProgress({ status: 'progress', ...bad })).toBeNull()
    }
  })

  it('never reports more loaded than the total', () => {
    expect(parseDownloadProgress({ status: 'progress', loaded: 12, total: 10 })).toEqual({
      loaded: 10,
      total: 10,
    })
  })
})

describe('downloadHint', () => {
  it('shows a whole percent and the size in decimal megabytes', () => {
    expect(downloadHint({ loaded: 158_000_000, total: 352_473_291 })).toBe(
      'Downloading · 44% of 352 MB'
    )
  })

  it('rounds the percent down, so it never says 100% before it is done', () => {
    expect(downloadHint({ loaded: 352_473_290, total: 352_473_291 })).toBe(
      'Downloading · 99% of 352 MB'
    )
  })

  it('says the model is loading once everything has arrived', () => {
    expect(downloadHint({ loaded: 352_473_291, total: 352_473_291 })).toBe('Loading model…')
  })
})

describe('createModelProgressStore', () => {
  it('keeps one value per feature', () => {
    const store = createModelProgressStore()
    store.publish('parallax', { loaded: 1, total: 4 })
    store.publish('caption', { loaded: 3, total: 4 })
    expect(store.get('parallax')).toEqual({ loaded: 1, total: 4 })
    expect(store.get('caption')).toEqual({ loaded: 3, total: 4 })
    expect(store.get('ocr')).toBeNull()
  })

  it('returns the same object until the next publish', () => {
    const store = createModelProgressStore()
    store.publish('parallax', { loaded: 1, total: 4 })
    expect(store.get('parallax')).toBe(store.get('parallax'))
  })

  it('tells listeners on publish and on a clear that removes something, not on an empty clear', () => {
    const store = createModelProgressStore()
    const listener = vi.fn()
    const off = store.subscribe(listener)
    store.clear('parallax')
    expect(listener).not.toHaveBeenCalled()
    store.publish('parallax', { loaded: 1, total: 4 })
    store.clear('parallax')
    expect(listener).toHaveBeenCalledTimes(2)
    expect(store.get('parallax')).toBeNull()
    off()
    store.publish('parallax', { loaded: 2, total: 4 })
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
