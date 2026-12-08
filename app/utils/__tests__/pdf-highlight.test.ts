import { describe, expect, it } from 'vitest'
import { pdfBoxToPercent, pdfSentenceOnPages, pdfSentenceRects, type PdfTextItem } from '../pdf-highlight'

const item = (str: string, x: number, y: number, width: number, hasEOL = false): PdfTextItem => ({ str, x, y, width, height: 10, hasEOL })

// Two lines of one page, as pdf.js reports them: "Hello wide world." then "Second line here."
const page: PdfTextItem[] = [
  item('Hello ', 10, 700, 30),
  item('wide ', 40, 700, 25),
  item('world.', 65, 700, 30, true),
  item('Second line ', 10, 686, 60),
  item('here.', 70, 686, 25, true),
]

describe('pdfSentenceRects', () => {
  it('boxes a sentence that sits on one line, cut at the characters it covers', () => {
    const m = pdfSentenceRects(page, 'wide world.')
    expect(m?.rects).toEqual([{ x: 40, y: 700, width: 55, height: 10 }])
  })
  it('gives one box per line when the sentence wraps', () => {
    const m = pdfSentenceRects(page, 'world. Second line here.')
    expect(m?.rects).toEqual([
      { x: 65, y: 700, width: 30, height: 10 },
      { x: 10, y: 686, width: 85, height: 10 },
    ])
  })
  it('cuts a partly covered item in proportion to its characters', () => {
    const m = pdfSentenceRects([item('abcdefghij', 0, 100, 100)], 'cdef')
    expect(m?.rects).toEqual([{ x: 20, y: 100, width: 40, height: 10 }])
  })
  it('resumes after the previous match and lands on the right copy of a repeated line', () => {
    const twice = [item('Yes.', 0, 50, 20, true), item('No.', 0, 40, 15, true), item('Yes.', 0, 30, 20, true)]
    const first = pdfSentenceRects(twice, 'Yes.')!
    expect(first.rects[0].y).toBe(50)
    expect(pdfSentenceRects(twice, 'Yes.', first.next)?.rects[0].y).toBe(30)
    expect(pdfSentenceRects(twice, 'Yes.', 0, 1)?.rects[0].y).toBe(30)
  })
  it('is null when the page does not contain the sentence', () => {
    expect(pdfSentenceRects(page, 'Nothing like this on the page.')).toBeNull()
  })
  it('still finds a sentence when the page has no space items between words', () => {
    const tight = [item('Hello', 0, 100, 50), item('wide', 50, 100, 40, true)]
    expect(pdfSentenceRects(tight, 'Hello wide')?.rects).toEqual([{ x: 0, y: 100, width: 90, height: 10 }])
  })
})

describe('pdfSentenceOnPages', () => {
  // The shape of a real cover page: the title, then the sentence carries on overleaf.
  const cover = [item('Storage Architecture', 10, 700, 100)]
  const body = [item('Distributed storage is layered.', 10, 780, 150, true)]

  it('splits a sentence that crosses a page break into each page’s boxes', () => {
    const m = pdfSentenceOnPages(cover, body, 'Storage Architecture Distributed storage is layered.')
    expect(m?.rects).toEqual([{ x: 10, y: 700, width: 100, height: 10 }])
    expect(m?.overflow).toEqual([{ x: 10, y: 780, width: 150, height: 10 }])
  })
  it('is null for a sentence that stays on one of the two pages', () => {
    expect(pdfSentenceOnPages(cover, body, 'Distributed storage is layered.')).toBeNull()
    expect(pdfSentenceOnPages(cover, body, 'Storage Architecture')).toBeNull()
  })
})

describe('pdfBoxToPercent', () => {
  it('places a box as a share of the page, from the top, with room for descenders', () => {
    // 500 × 800 pt page: the box's top edge is 800 - (700 + 10) = 90 pt down; 20 % of the height is added below.
    expect(pdfBoxToPercent({ x: 40, y: 700, width: 55, height: 10 }, 500, 800)).toEqual({ left: 8, top: 11.25, width: 11, height: 1.5 })
  })
})
