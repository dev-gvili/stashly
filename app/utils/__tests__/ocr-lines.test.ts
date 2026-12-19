import { describe, expect, it } from 'vitest'
import { chunkText } from '@/services/search-actions'
import { layoutLines, type RecognizedLine } from '../paddle-ocr'
import { placeOcrLines } from '../ocr-lines'
import { findingBox, findingsFromDetectors, toFindingRows } from '../tripwire-findings'
import { findingLinkSearch } from '../tripwire-findings'
import { highlightValue, parseHighlightBox } from '../search-evidence'
import real from '../../../tests/e2e/assets/tripwire/scan-ocr.json'

/**
 * What PaddleOCR, in Chrome, read from `tests/e2e/assets/tripwire/scan.pdf` (a
 * picture of a payslip page with no text layer), as the browser posted it to
 * `save_ocr_page` on 19 Dec 2026: the page's text, and each line with its
 * offsets and its box as fractions of the page. Nothing here is made up; the
 * pixel boxes below are those fractions on a 1588 x 2246 px page, the size the
 * test PDF renders at 2x.
 */
const { text, lines } = real as {
  text: string
  lines: { text: string; start: number; end: number; x: number; y: number; w: number; h: number }[]
}
const W = 1588
const H = 2246
const recognized: RecognizedLine[] = lines.map((l) => ({
  text: l.text,
  confidence: 0.99,
  x0: l.x * W,
  y0: l.y * H,
  x1: (l.x + l.w) * W,
  y1: (l.y + l.h) * H,
}))

describe('layoutLines on the lines PaddleOCR read from the scan', () => {
  it('builds the same text and puts each line at the offsets the browser sent', () => {
    // The detector returns lines in no order; the page text puts them in reading order.
    const shuffled = [recognized[3], recognized[5], recognized[0], recognized[4], recognized[2], recognized[1]]
    const laid = layoutLines(shuffled)
    expect(laid.text).toBe(text)
    expect(laid.placed.map((p) => [p.line.text, p.start, p.end])).toEqual(
      lines.map((l) => [l.text, l.start, l.end])
    )
  })
})

describe('placeOcrLines', () => {
  it('stores every line of the real page at its offsets', () => {
    const rows = placeOcrLines(text, lines)
    expect(rows).toHaveLength(6)
    expect(rows.map((r) => [r.ord, r.charStart, r.charEnd])).toEqual(lines.map((l, i) => [i, l.start, l.end]))
  })

  it('counts the CRLF a browser sends for every line break, as the stored text does', () => {
    // What the server receives: the form field with each \n sent as \r\n
    // (captured on 19 Dec 2026, the stored chunk read "…2026\r\nEmployee…").
    const sent = text.replace(/\n/g, '\r\n')
    const rows = placeOcrLines(sent, lines)
    expect(rows).toHaveLength(6)
    for (const row of rows) expect(sent.slice(row.charStart, row.charEnd)).toBe(row.text)
    expect(rows[1].charStart).toBe(lines[1].start + 1)
    // A lone \n among CRLFs is not text this can place.
    expect(placeOcrLines(sent.replace('\r\n', '\n'), lines)).toEqual([])
  })

  it('moves the offsets by what the server trims off the start', () => {
    const padded = placeOcrLines(`\n  ${text}`, lines.map((l) => ({ ...l, start: l.start + 3, end: l.end + 3 })))
    expect(padded.map((r) => r.charStart)).toEqual(lines.map((l) => l.start))
  })

  it('stores none when one line is not the text it claims', () => {
    const wrong = lines.map((l, i) => (i === 2 ? { ...l, start: l.start + 1, end: l.end + 1 } : l))
    expect(placeOcrLines(text, wrong)).toEqual([])
    expect(placeOcrLines(text, lines.map((l, i) => (i === 4 ? { ...l, text: 'expense.' } : l)))).toEqual([])
  })

  it('stores none for text with a NUL character, whose offsets would have moved', () => {
    expect(placeOcrLines(`${text.slice(0, 5)}\u0000${text.slice(5)}`, lines)).toEqual([])
  })
})

describe('a finding on the real scan opens on its line', () => {
  const chunks = chunkText(text).map((chunk) => ({ ...chunk, pageNum: 1 }))
  const found = findingsFromDetectors(chunks).map((f) => ({ ...f, pageNum: 1 }))
  const ocr = lines.map((l) => ({ pageNum: 1, text: l.text, charStart: l.start, charEnd: l.end, x: l.x, y: l.y, w: l.w, h: l.h }))
  const boxOf = (l: (typeof lines)[number]) => ({ x: l.x, y: l.y, w: l.w, h: l.h })

  it('finds the IBAN, the card, the ID and the phone, each on its own line of the page', () => {
    expect(found.map((f) => f.kind).sort()).toEqual(['iban', 'israeli-id', 'payment-card', 'phone'])
    const iban = found.find((f) => f.kind === 'iban')!
    const card = found.find((f) => f.kind === 'payment-card')!
    const id = found.find((f) => f.kind === 'israeli-id')!
    expect(findingBox(iban, chunks, ocr)).toEqual(boxOf(lines[3]))
    expect(findingBox(card, chunks, ocr)).toEqual(boxOf(lines[3]))
    expect(findingBox(id, chunks, ocr)).toEqual(boxOf(lines[2]))
    expect(findingBox(found.find((f) => f.kind === 'phone')!, chunks, ocr)).toEqual(boxOf(lines[2]))
  })

  it('finds the same lines when the stored text has the CRLF the browser sent', () => {
    const sent = text.replace(/\n/g, '\r\n')
    const crlfChunks = chunkText(sent).map((chunk) => ({ ...chunk, pageNum: 1 }))
    const crlfFound = findingsFromDetectors(crlfChunks).map((f) => ({ ...f, pageNum: 1 }))
    const stored = placeOcrLines(sent, lines).map((row) => ({
      pageNum: 1, text: row.text, charStart: row.charStart, charEnd: row.charEnd, x: row.x, y: row.y, w: row.w, h: row.h,
    }))
    const iban = crlfFound.find((f) => f.kind === 'iban')!
    expect(findingBox(iban, crlfChunks, stored)).toEqual(boxOf(lines[3]))
    expect(findingBox(crlfFound.find((f) => f.kind === 'israeli-id')!, crlfChunks, stored)).toEqual(boxOf(lines[2]))
  })

  it('puts the box in the link, which the viewer reads back', () => {
    const rows = toFindingRows(found, chunks, ocr)
    const iban = rows.find((r) => r.kind === 'iban')!
    const params = new URLSearchParams(iban.search!)
    expect(params.get('page')).toBe('1')
    expect(parseHighlightBox(params.get('hl'))).toEqual(
      parseHighlightBox(highlightValue(boxOf(lines[3])))
    )
  })

  it('links to the page only when the page has no lines, and to nothing without a page', () => {
    const noLines = toFindingRows(found, chunks, [])
    expect(noLines.every((r) => r.search === 'page=1')).toBe(true)
    expect(findingBox({ charStart: 0, charEnd: 4, pageNum: null }, chunks, ocr)).toBeNull()
    expect(findingLinkSearch({ pageNum: null })).toBeNull()
  })

  it('gives no box when the lines do not match the text the finding is in', () => {
    const iban = found.find((f) => f.kind === 'iban')!
    // Lines of another page, or lines whose text is not what was scanned.
    expect(findingBox(iban, chunks, ocr.map((l) => ({ ...l, pageNum: 2 })))).toBeNull()
    expect(findingBox(iban, chunks, ocr.map((l) => ({ ...l, text: 'x'.repeat(l.text.length) })))).toBeNull()
  })
})

describe('the hl value', () => {
  it('round trips a real box and refuses what is not a box', () => {
    const box = { x: lines[3].x, y: lines[3].y, w: lines[3].w, h: lines[3].h }
    expect(parseHighlightBox(highlightValue(box))).toEqual({
      x: 0.0464,
      y: 0.1335,
      w: 0.8671,
      h: 0.0174,
    })
    for (const bad of [null, '', '1,2,3', 'a,b,c,d', '0.5,0.5,0.6,0.1', '0,0,0,0.1', '-0.1,0,0.5,0.5', '0.1,0.1,,0.2']) {
      expect(parseHighlightBox(bad)).toBeNull()
    }
  })
})
