/**
 * Finds the sentence Echo's player is on in a PDF and says where it sits, so
 * the stage can paint it and keep it in view. The PDF stage is canvas-only,
 * so the text comes from pdf.js (`getTextContent`, once per page, kept) and
 * `pdfSentenceRects` does the matching.
 *
 * Scanned pages have no text items, so they never match: nothing is painted
 * for them (their OCR boxes are not stored).
 *
 * @param doc - The loaded pdf.js document, or null while it loads.
 * @param itemId - The item whose narration is playing.
 * @param pageEls - The stage's page elements by page number, for scrolling.
 * @param scrollRef - The stage's scroll area, for the reader-input pause.
 */
import { echoStore } from '@/ai/features/echo/store'
import { keepInView, useReaderInput } from '@/hooks/useNarrationHighlight'
import { usePlayingSegment } from '@/hooks/useEcho'
import { occurrenceBefore } from '@/utils/narration-playback'
import { pdfBoxToPixels, pdfSentenceRects, type PdfBox, type PdfTextItem } from '@/utils/pdf-highlight'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useRef, useState, type RefObject } from 'react'

/** Where the sentence is: its page, that page's height in PDF units, and its boxes in PDF units. */
export interface PdfHighlight {
  page: number
  pageHeight: number
  rects: PdfBox[]
}

interface PageText {
  height: number
  items: PdfTextItem[]
}

async function readPageText(doc: PDFDocumentProxy, pageNumber: number): Promise<PageText> {
  const page = await doc.getPage(pageNumber)
  const [, bottom, , top] = page.view
  const content = await page.getTextContent()
  const items: PdfTextItem[] = []
  for (const raw of content.items) {
    // Marked-content entries carry no text.
    if (!('str' in raw)) continue
    items.push({
      str: raw.str,
      x: raw.transform[4],
      y: raw.transform[5],
      width: raw.width,
      height: raw.height || Math.abs(raw.transform[3]),
      hasEOL: raw.hasEOL,
    })
  }
  return { height: top - bottom, items }
}

export function usePdfNarrationHighlight(
  doc: PDFDocumentProxy | null,
  itemId: string,
  pageEls: RefObject<Map<number, HTMLDivElement>>,
  scrollRef: RefObject<HTMLElement | null>
): PdfHighlight | null {
  const segment = usePlayingSegment(itemId)
  const [highlight, setHighlight] = useState<PdfHighlight | null>(null)
  const texts = useRef(new Map<number, Promise<PageText>>())
  const resume = useRef<{ segment: number; page: number; next: number } | null>(null)
  const lastInputAt = useReaderInput(scrollRef)

  useEffect(() => {
    texts.current = new Map()
    resume.current = null
  }, [doc])

  useEffect(() => {
    const narration = echoStore.get(itemId)
    const sentence = segment === null ? null : narration?.meta.segments[segment]?.text
    if (!doc || segment === null || !sentence) {
      setHighlight(null)
      return
    }
    let cancelled = false
    const pageText = (n: number) => {
      let text = texts.current.get(n)
      if (!text) texts.current.set(n, (text = readPageText(doc, n)))
      return text
    }
    void (async () => {
      const previous = resume.current
      const sequential = previous !== null && segment === previous.segment + 1
      // The next sentence is on the same page or a later one; a seek searches every page, from the first.
      const order = Array.from({ length: doc.numPages }, (_, i) => i + 1)
      const start = sequential ? previous.page : 1
      let skip = sequential ? 0 : occurrenceBefore(narration?.meta.segments ?? [], segment)
      for (const n of order.filter((p) => p >= start)) {
        const { height, items } = await pageText(n)
        if (cancelled) return
        const from = sequential && n === previous.page ? previous.next : 0
        for (let copy = 0; ; copy++) {
          const match = pdfSentenceRects(items, sentence, from, sequential ? 0 : copy)
          if (!match) break
          if (skip === 0 || sequential) {
            resume.current = { segment, page: n, next: match.next }
            setHighlight({ page: n, pageHeight: height, rects: match.rects })
            return
          }
          skip--
        }
      }
      if (!cancelled) setHighlight(null)
    })()
    return () => {
      cancelled = true
    }
  }, [doc, itemId, segment])

  // Keep the sentence in view once its boxes are on the page.
  useEffect(() => {
    if (!highlight) return
    const pageEl = pageEls.current?.get(highlight.page)
    if (!pageEl) return
    const scale = pageEl.getBoundingClientRect().height / highlight.pageHeight
    const first = pdfBoxToPixels(highlight.rects[0], highlight.pageHeight, scale)
    const last = pdfBoxToPixels(highlight.rects.at(-1)!, highlight.pageHeight, scale)
    const pageRect = pageEl.getBoundingClientRect()
    const top = pageRect.top + first.top
    const bottom = pageRect.top + last.top + last.height
    keepInView(pageEl, new DOMRect(pageRect.left + first.left, top, first.width, bottom - top), lastInputAt.current)
  }, [highlight, pageEls, lastInputAt])

  return highlight
}
