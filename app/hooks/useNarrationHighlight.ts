/**
 * Paints the sentence Echo's player is on inside a rendered document and keeps
 * it in view. Uses the CSS Custom Highlight API (`::highlight(stashly-echo)`,
 * globals.css), like `useMarkdownLanding`, so React's DOM is never edited.
 *
 * @param root - The element the document's text renders inside (it may scroll).
 * @param itemId - The item whose narration is playing.
 */
import { echoStore } from '@/ai/features/echo/store'
import { usePlayingSegment } from '@/hooks/useEcho'
import { findSentence } from '@/utils/narration-playback'
import { useEffect, useRef, type RefObject } from 'react'

const ECHO_HIGHLIGHT = 'stashly-echo'

function textNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('script, style, [aria-hidden="true"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  })
  const out: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text)
  return out
}

/**
 * Scrolls `rect` to the middle of its scroll container when it is out of view.
 * The lower 40% counts as out of view: Echo's player floats over the bottom.
 */
function keepInView(element: Element, rect: DOMRect) {
  let scroller: Element | null = element.parentElement
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) {
    scroller = scroller.parentElement
  }
  const view = scroller?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight)
  if (rect.top >= view.top + 24 && rect.bottom <= view.top + view.height * 0.6) return
  const target = (scroller?.scrollTop ?? scrollY) + rect.top - view.top - view.height / 2 + rect.height / 2
  ;(scroller ?? document.scrollingElement)?.scrollTo({ top: target, behavior: 'smooth' })
}

export function useNarrationHighlight(root: RefObject<HTMLElement | null>, itemId: string) {
  const segment = usePlayingSegment(itemId)
  const resume = useRef<{ segment: number; next: number } | null>(null)

  useEffect(() => {
    const highlights = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null
    const container = root.current
    const sentence = segment === null ? null : echoStore.get(itemId)?.meta.segments[segment]?.text
    if (!highlights || !container || !sentence) {
      highlights?.delete(ECHO_HIGHLIGHT)
      return
    }
    const nodes = textNodes(container)
    // The next sentence is searched from where the last one ended, so a repeated line lands on the right copy.
    const from = resume.current && segment === resume.current.segment + 1 ? resume.current.next : 0
    const match = findSentence(
      nodes.map((n) => n.data),
      sentence,
      from
    )
    if (!match) {
      highlights.delete(ECHO_HIGHLIGHT)
      return
    }
    resume.current = { segment: segment!, next: match.next }
    const range = document.createRange()
    range.setStart(nodes[match.start.node], match.start.offset)
    range.setEnd(nodes[match.end.node], match.end.offset)
    // A table row matched by its first cell is painted whole.
    const row = match.partial ? nodes[match.start.node].parentElement?.closest('tr') : null
    if (row && container.contains(row)) range.selectNodeContents(row)
    highlights.set(ECHO_HIGHLIGHT, new Highlight(range))
    keepInView(nodes[match.start.node].parentElement ?? container, range.getBoundingClientRect())
  }, [root, itemId, segment])

  useEffect(() => () => {
    if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete(ECHO_HIGHLIGHT)
  }, [])
}
