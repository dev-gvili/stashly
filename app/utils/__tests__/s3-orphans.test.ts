import { describe, expect, it } from 'vitest'
import { classifyObject, itemScopedId, thumbnailItemId } from '../s3-orphans'

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-10-01T12:00:00Z')
const daysAgo = (n: number) => new Date(now.getTime() - n * DAY)
const refs = {
  fileKeys: new Set(['fld_1/report.pdf']),
  liveItemIds: new Set(['item_live']),
}

describe('thumbnailItemId', () => {
  it('reads the item id from a thumbnail key', () => {
    expect(thumbnailItemId('thumbnails/item_abc.webp')).toBe('item_abc')
  })
  it('returns null for a file key, even one that mentions thumbnails', () => {
    expect(thumbnailItemId('fld_1/thumbnails/item_abc.webp')).toBeNull()
    expect(thumbnailItemId('fld_1/report.pdf')).toBeNull()
  })
})

describe('itemScopedId', () => {
  it('reads the item id from a thumbnail or a depth-map key', () => {
    expect(itemScopedId('thumbnails/item_abc.webp')).toBe('item_abc')
    expect(itemScopedId('depth/item_abc.png')).toBe('item_abc')
    expect(itemScopedId('depth/item_abc.webp')).toBe('item_abc')
    expect(itemScopedId('narration/item_abc.ogg')).toBe('item_abc')
    expect(itemScopedId('narration/item_abc.json')).toBe('item_abc')
  })
  it('returns null for a file key, even one under a depth folder', () => {
    expect(itemScopedId('fld_1/depth/item_abc.png')).toBeNull()
    expect(itemScopedId('fld_1/report.pdf')).toBeNull()
  })
})

describe('classifyObject', () => {
  it('keeps the depth map of an item that still exists, however old', () => {
    expect(classifyObject({ key: 'depth/item_live.png', lastModified: daysAgo(30) }, refs, now, DAY)).toBe('referenced')
    expect(classifyObject({ key: 'depth/item_live.webp', lastModified: daysAgo(30) }, refs, now, DAY)).toBe('referenced')
  })

  it('flags an old depth map whose item is gone', () => {
    expect(classifyObject({ key: 'depth/item_gone.png', lastModified: daysAgo(3) }, refs, now, DAY)).toBe('orphan-depth-map')
    expect(classifyObject({ key: 'depth/item_gone.webp', lastModified: daysAgo(3) }, refs, now, DAY)).toBe('orphan-depth-map')
  })

  it('keeps the narration of an item that still exists, and flags it once the item is gone', () => {
    expect(classifyObject({ key: 'narration/item_live.ogg', lastModified: daysAgo(30) }, refs, now, DAY)).toBe('referenced')
    expect(classifyObject({ key: 'narration/item_live.json', lastModified: daysAgo(30) }, refs, now, DAY)).toBe('referenced')
    expect(classifyObject({ key: 'narration/item_gone.ogg', lastModified: daysAgo(3) }, refs, now, DAY)).toBe('orphan-narration')
    expect(classifyObject({ key: 'narration/item_gone.json', lastModified: daysAgo(3) }, refs, now, DAY)).toBe('orphan-narration')
  })

  it('keeps a file a File row points at', () => {
    expect(classifyObject({ key: 'fld_1/report.pdf', lastModified: daysAgo(30) }, refs, now, DAY)).toBe('referenced')
  })

  it('keeps the thumbnail of an item that still exists', () => {
    expect(classifyObject({ key: 'thumbnails/item_live.webp', lastModified: daysAgo(30) }, refs, now, DAY)).toBe('referenced')
  })

  it('flags an old file nothing references', () => {
    expect(classifyObject({ key: 'fld_gone/old.pdf', lastModified: daysAgo(3) }, refs, now, DAY)).toBe('orphan-file')
  })

  it('flags an old thumbnail whose item is gone', () => {
    expect(classifyObject({ key: 'thumbnails/item_gone.webp', lastModified: daysAgo(3) }, refs, now, DAY)).toBe('orphan-thumbnail')
  })

  it('keeps an unreferenced object younger than the age floor — likely an upload in flight', () => {
    expect(classifyObject({ key: 'fld_1/uploading.mov', lastModified: new Date(now.getTime() - 60_000) }, refs, now, DAY)).toBe('too-young')
  })

  it('never deletes a referenced object, however old', () => {
    expect(classifyObject({ key: 'fld_1/report.pdf', lastModified: daysAgo(3650) }, refs, now, DAY)).toBe('referenced')
  })
})
