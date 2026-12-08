/**
 * Where a narrated sentence sits on a PDF page, from the page's text items as
 * pdf.js reports them, so the stage can paint it. Pure: the stage gets the
 * items (`page.getTextContent()`) and turns the boxes into screen pixels.
 *
 * Reuses `findSentence`, which already matches a sentence across text nodes
 * with whitespace collapsed: here a page's items are the nodes.
 */
import { findSentence } from '@/utils/narration-playback'

/** One run of text on a page, in PDF units (origin bottom-left; `y` is the bottom of the box). */
export interface PdfTextItem {
  str: string
  x: number
  y: number
  width: number
  height: number
  /** pdf.js marks the last item of a line, which carries no space of its own. */
  hasEOL?: boolean
}

export interface PdfBox {
  x: number
  y: number
  width: number
  height: number
}

export interface PdfSentenceMatch {
  /** One box per line the sentence covers. */
  rects: PdfBox[]
  /** Index into the page's collapsed text just past the match, to resume from. */
  next: number
}

/**
 * The boxes of `sentence` on a page, or null when the page does not contain it.
 * `from` resumes after an earlier match; `occurrence` picks which copy of a
 * repeated line to land on when searching from the start.
 */
export function pdfSentenceRects(items: readonly PdfTextItem[], sentence: string, from = 0, occurrence = 0): PdfSentenceMatch | null {
  // A line's last item has no trailing space in pdf.js, so lines would glue together.
  const texts = items.map((item) => (item.hasEOL && !/\s$/.test(item.str) ? `${item.str} ` : item.str))
  // Some PDFs have no space items between words: then every item reads as a word of its own.
  const match =
    findSentence(texts, sentence, from, occurrence) ??
    findSentence(
      texts.map((t) => (/\s$/.test(t) ? t : `${t} `)),
      sentence,
      from,
      occurrence
    )
  if (!match) return null

  const pieces: PdfBox[] = []
  for (let n = match.start.node; n <= match.end.node; n++) {
    const item = items[n]
    const length = item.str.length
    if (length === 0) continue
    const start = Math.min(length, n === match.start.node ? match.start.offset : 0)
    const end = Math.min(length, n === match.end.node ? match.end.offset : length)
    if (end <= start) continue
    pieces.push({
      x: item.x + (item.width * start) / length,
      y: item.y,
      width: (item.width * (end - start)) / length,
      height: item.height,
    })
  }

  // Pieces on one line become one box.
  const rects: PdfBox[] = []
  for (const piece of pieces) {
    const last = rects.at(-1)
    if (last && Math.abs(last.y - piece.y) < Math.max(last.height, piece.height) / 2) {
      const right = Math.max(last.x + last.width, piece.x + piece.width)
      last.x = Math.min(last.x, piece.x)
      last.width = right - last.x
      last.height = Math.max(last.height, piece.height)
    } else {
      rects.push({ ...piece })
    }
  }
  return rects.length > 0 ? { rects, next: match.next } : null
}

/** A box in PDF units as CSS pixels on the rendered page (`scale` px per PDF unit), a fifth of its height taller for descenders. */
export function pdfBoxToPixels(box: PdfBox, pageHeight: number, scale: number): { left: number; top: number; width: number; height: number } {
  return {
    left: box.x * scale,
    top: (pageHeight - (box.y + box.height)) * scale,
    width: box.width * scale,
    height: box.height * 1.2 * scale,
  }
}
