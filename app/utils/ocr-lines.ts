import { stripNulChars } from '@/utils/search-text'

/**
 * A line of an OCR'd page with its box, as the browser sends it with the page
 * (`save_ocr_page`): offsets into the text it sends, and the box as fractions
 * (0 to 1) of the page image. Pure, so the checks below are unit-tested.
 */
export interface OcrLineInput {
  text: string
  start: number
  end: number
  x: number
  y: number
  w: number
  h: number
}

/** The row stored for a line (`OcrLine`): offsets into the *stored* page text. */
export interface OcrLineRow extends OcrLineInput {
  ord: number
  charStart: number
  charEnd: number
}

/**
 * The lines to store for a page, or none. The server stores a page's text
 * trimmed (`appendSearchPage`), so the browser's offsets are moved by what was
 * trimmed off the start, and every line must then be exactly the text it
 * claims at that place. One line that isn't, or a NUL character removed from
 * the text, means no lines at all: a box is stored only where it is known to
 * belong to its text, never guessed.
 *
 * @example
 * placeOcrLines('  Pay IBAN', [{ text: 'Pay IBAN', start: 2, end: 10, x: 0, y: 0, w: 1, h: 1 }])
 * // → [{ …, ord: 0, charStart: 0, charEnd: 8 }]
 */
export function placeOcrLines(sent: string, lines: readonly OcrLineInput[]): OcrLineRow[] {
  const clean = stripNulChars(sent)
  if (clean.length !== sent.length) return []
  const lead = clean.length - clean.trimStart().length
  const stored = clean.trim()
  const rows: OcrLineRow[] = []
  for (const [ord, line] of lines.entries()) {
    const charStart = line.start - lead
    const charEnd = line.end - lead
    if (charStart < 0 || charEnd <= charStart || charEnd > stored.length) return []
    if (stored.slice(charStart, charEnd) !== line.text) return []
    rows.push({ ...line, ord, charStart, charEnd })
  }
  return rows
}
