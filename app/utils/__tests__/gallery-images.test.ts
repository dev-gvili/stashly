import { describe, expect, it } from 'vitest'
import { galleryTake, toGalleryImage, type GallerySourceItem } from '../gallery-images'

const item: GallerySourceItem = {
  id: 'item_1',
  name: 'IMG_2041.jpg',
  type: 'file',
  category: 'image',
  parentId: 'item_root',
  size: 4_812_345n,
  createdAt: new Date('2026-12-25T08:00:00Z'),
  pins: [],
  file: { mimeType: 'image/jpeg' },
  image: { width: 4032, height: 2688 },
  thumbnails: [],
}

describe('galleryTake', () => {
  it('lists whole pages, one at least', () => {
    expect([50, 51, 100, 101].map(galleryTake)).toEqual([50, 100, 100, 150])
  })

  it('never lists from the oldest, nothing or everything', () => {
    expect([0, -50, NaN].map(galleryTake)).toEqual([50, 50, 50])
    expect(galleryTake(1e12)).toBe(10_000)
  })
})

describe('toGalleryImage', () => {
  it('a photo without a thumbnail has no src, and what making one needs', () => {
    expect(toGalleryImage(item)).toMatchObject({
      src: null,
      name: 'IMG_2041.jpg',
      mimeType: 'image/jpeg',
      bytes: 4_812_345,
      width: 4032,
      height: 2688,
    })
  })

  it('a colour placeholder is not a thumbnail', () => {
    const thumbnails = [
      { url: '#aabbcc', width: null, height: null },
      { url: 'https://signed/x.webp', width: 512, height: 512 },
    ]
    expect(toGalleryImage({ ...item, thumbnails: thumbnails.slice(0, 1) }).src).toBeNull()
    expect(toGalleryImage({ ...item, thumbnails }).src).toBe('https://signed/x.webp')
  })
})
