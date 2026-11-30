import { describe, expect, it } from 'vitest'
import {
  CAPTION_MAX_CHARS,
  cleanCaption,
  fitLongEdge,
  isCaptionableImage,
} from '../caption-text'

describe('cleanCaption', () => {
  it('drops a filler opener and capitalises the rest', () => {
    expect(cleanCaption('This image shows a red bicycle leaning on a brick wall.')).toBe(
      'A red bicycle leaning on a brick wall.',
    )
    expect(cleanCaption('In this picture, two dogs run across a beach.')).toBe(
      'Two dogs run across a beach.',
    )
    expect(cleanCaption('The image depicts a city skyline at night.')).toBe(
      'A city skyline at night.',
    )
    // Florence-2's own opener, from a real photo (30 Nov 2026).
    expect(
      cleanCaption('In this image we can see a boy sitting on the rock. In the background there are rocks and sky.'),
    ).toBe('A boy sitting on the rock. In the background there are rocks and sky.')
    expect(cleanCaption('In this image, we can see a screen with some text.')).toBe(
      'A screen with some text.',
    )
    // Seen from SmolVLM2 on a real screenshot (30 Nov 2026).
    expect(cleanCaption(' The image is a screenshot of a file list with two rows selected.')).toBe(
      'A screenshot of a file list with two rows selected.',
    )
  })

  it('keeps a caption that starts with a real subject', () => {
    expect(cleanCaption('The Eiffel Tower stands under a grey sky.')).toBe(
      'The Eiffel Tower stands under a grey sky.',
    )
  })

  it('cuts an unfinished last sentence left by the token limit', () => {
    expect(cleanCaption('A cat sleeps on a sofa. A lamp stands next to')).toBe(
      'A cat sleeps on a sofa.',
    )
  })

  it('keeps an unfinished sentence when it is the only one', () => {
    expect(cleanCaption('A cat sleeping on a grey sofa')).toBe('A cat sleeping on a grey sofa')
  })

  it('drops a sentence that repeats the one before it', () => {
    expect(
      cleanCaption('A man rides a horse. A man rides a horse. A man rides a horse.'),
    ).toBe('A man rides a horse.')
  })

  it('collapses whitespace and newlines', () => {
    expect(cleanCaption('  A   kitchen\nwith   white cabinets. ')).toBe(
      'A kitchen with white cabinets.',
    )
  })

  it('returns null for output with too little to say', () => {
    expect(cleanCaption('')).toBeNull()
    expect(cleanCaption('   ')).toBeNull()
    expect(cleanCaption('This image shows')).toBeNull()
    expect(cleanCaption('A cat.')).toBeNull()
  })

  it('caps the length at a sentence boundary', () => {
    const sentence = 'A long row of parked cars lines the narrow street. '
    const caption = cleanCaption(sentence.repeat(1).concat(
      Array.from({ length: 40 }, (_, i) => `Car number ${i} is blue. `).join(''),
    ))
    expect(caption).not.toBeNull()
    expect(caption!.length).toBeLessThanOrEqual(CAPTION_MAX_CHARS)
    expect(caption!.endsWith('.')).toBe(true)
  })
})

describe('fitLongEdge', () => {
  it('brings the long side down, keeping the aspect', () => {
    expect(fitLongEdge(4000, 3000, 1024)).toEqual({ width: 1024, height: 768 })
    expect(fitLongEdge(1080, 1920, 1024)).toEqual({ width: 576, height: 1024 })
  })

  it('never scales up', () => {
    expect(fitLongEdge(300, 200, 1024)).toEqual({ width: 300, height: 200 })
  })

  it('never returns a zero side', () => {
    expect(fitLongEdge(10_000, 1, 1024)).toEqual({ width: 1024, height: 1 })
  })
})

describe('isCaptionableImage', () => {
  it('accepts raster formats the browser decodes', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'IMAGE/JPEG']) {
      expect(isCaptionableImage(type)).toBe(true)
    }
  })

  it('refuses SVG, HEIC, non-images and missing types', () => {
    for (const type of ['image/svg+xml', 'image/heic', 'application/pdf', '', null, undefined]) {
      expect(isCaptionableImage(type)).toBe(false)
    }
  })
})
