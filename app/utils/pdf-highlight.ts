/**
 * Where a narrated sentence sits on a PDF page, from the page's text items as
 * pdf.js reports them, so the stage can paint it. Pure: the stage gets the
 * items (`page.getTextContent()`) and turns the boxes into screen pixels.
 *
 * Reuses `findSentence`, which already matches a sentence across text nodes
 * with whitespace collapsed: here a page's items are the nodes.
 */
import { findSentence, type TextMatch } from '@/utils/narration-playback'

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
  /** Only the sentence's opening matched. */
  partial: boolean
}

function match(items: readonly PdfTextItem[], sentence: string, from: number, occurrence: number): TextMatch | null {
  // A line's last item has no trailing space in pdf.js, so lines would glue together.
  const texts = items.map((item) => (item.hasEOL && !/\s$/.test(item.str) ? `${item.str} ` : item.str))
  // Some PDFs have no space items between words: then every item reads as a word of its own.
  return (
    findSentence(texts, sentence, from, occurrence) ??
    findSentence(
      texts.map((t) => (/\s$/.test(t) ? t : `${t} `)),
      sentence,
      from,
      occurrence
    )
  )
}

/** One box per line for the part of `found` that lies in items `first` to `last`. */
function lineBoxes(items: readonly PdfTextItem[], found: TextMatch, first: number, last: number): PdfBox[] {
  const rects: PdfBox[] = []
  for (let n = Math.max(first, found.start.node); n <= Math.min(last, found.end.node); n++) {
    const item = items[n]
    const length = item.str.length
    if (length === 0) continue
    const start = Math.min(length, n === found.start.node ? found.start.offset : 0)
    const end = Math.min(length, n === found.end.node ? found.end.offset : length)
    if (end <= start) continue
    const piece = {
      x: item.x + (item.width * start) / length,
      y: item.y,
      width: (item.width * (end - start)) / length,
      height: item.height,
    }
    // Pieces on one line become one box.
    const previous = rects.at(-1)
    if (previous && Math.abs(previous.y - piece.y) < Math.max(previous.height, piece.height) / 2) {
      const right = Math.max(previous.x + previous.width, piece.x + piece.width)
      previous.x = Math.min(previous.x, piece.x)
      previous.width = right - previous.x
      previous.height = Math.max(previous.height, piece.height)
    } else {
      rects.push(piece)
    }
  }
  return rects
}

/**
 * The boxes of `sentence` on a page, or null when the page does not contain it.
 * `from` resumes after an earlier match; `occurrence` picks which copy of a
 * repeated line to land on when searching from the start.
 */
export function pdfSentenceRects(items: readonly PdfTextItem[], sentence: string, from = 0, occurrence = 0): PdfSentenceMatch | null {
  const found = match(items, sentence, from, occurrence)
  if (!found) return null
  const rects = lineBoxes(items, found, 0, items.length - 1)
  return rects.length > 0 ? { rects, next: found.next, partial: found.partial } : null
}

/**
 * The boxes of a whole sentence that starts on one page and ends on the next:
 * `rects` on the first, `overflow` on the second. Null unless it crosses.
 */
export function pdfSentenceOnPages(
  first: readonly PdfTextItem[],
  second: readonly PdfTextItem[],
  sentence: string,
  from = 0
): { rects: PdfBox[]; overflow: PdfBox[] } | null {
  // The break between the pages reads as a space, like a line's end.
  const items = [...first.map((item, i) => (i === first.length - 1 ? { ...item, hasEOL: true } : item)), ...second]
  const found = match(items, sentence, from, 0)
  if (!found || found.partial) return null
  const rects = lineBoxes(items, found, 0, first.length - 1)
  const overflow = lineBoxes(items, found, first.length, items.length - 1)
  return rects.length > 0 && overflow.length > 0 ? { rects, overflow } : null
}

/**
 * A box in PDF units as percentages of the page, a fifth of its height taller
 * for descenders. Percentages follow the canvas however wide CSS draws it.
 */
export function pdfBoxToPercent(box: PdfBox, pageWidth: number, pageHeight: number): { left: number; top: number; width: number; height: number } {
  return {
    left: (box.x * 100) / pageWidth,
    top: ((pageHeight - (box.y + box.height)) * 100) / pageHeight,
    width: (box.width * 100) / pageWidth,
    height: (box.height * 120) / pageHeight,
  }
}
