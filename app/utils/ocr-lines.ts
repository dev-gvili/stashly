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
 * A browser sends a form field's line breaks as CRLF (`FormData` turns every
 * `\n` into `\r\n`), while its offsets count the page's text with plain `\n`.
 * The stored text keeps the CRLF, and so do the chunks and findings cut from
 * it, so the offsets stored here are moved by one for every break before them.
 * Text with a lone `\n` or `\r` among CRLFs gets no lines.
 *
 * @example
 * placeOcrLines('  Pay IBAN', [{ text: 'Pay IBAN', start: 2, end: 10, x: 0, y: 0, w: 1, h: 1 }])
 * // → [{ …, ord: 0, charStart: 0, charEnd: 8 }]
 * placeOcrLines('Hello\r\nworld', [{ text: 'world', start: 6, end: 11, … }])
 * // → [{ …, ord: 0, charStart: 7, charEnd: 12 }]
 */
export function placeOcrLines(sent: string, lines: readonly OcrLineInput[]): OcrLineRow[] {
  const clean = stripNulChars(sent)
  if (clean.length !== sent.length) return []
  const crlf = clean.includes('\r\n')
  if (crlf ? /(?:^|[^\r])\n|\r(?!\n)/.test(clean) : clean.includes('\r')) return []
  // The browser's text: line breaks as plain `\n`.
  const original = crlf ? clean.replace(/\r\n/g, '\n') : clean
  const lead = original.length - original.trimStart().length
  const trimmed = original.trim()
  // Offsets in the stored text: one more for every break (a `\r`) before it.
  const breaksBefore = (offset: number) => (crlf ? trimmed.slice(0, offset).split('\n').length - 1 : 0)
  const stored = crlf ? trimmed.replace(/\n/g, '\r\n') : trimmed
  const rows: OcrLineRow[] = []
  for (const [ord, line] of lines.entries()) {
    const start = line.start - lead
    const end = line.end - lead
    if (start < 0 || end <= start || end > trimmed.length) return []
    if (trimmed.slice(start, end) !== line.text) return []
    const charStart = start + breaksBefore(start)
    const charEnd = end + breaksBefore(end)
    if (stored.slice(charStart, charEnd) !== line.text) return []
    rows.push({ ...line, ord, charStart, charEnd })
  }
  return rows
}
