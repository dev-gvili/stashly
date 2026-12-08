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
import { autoScrollPaused, coveredByCard, findSentence, occurrenceBefore, scrollDelta } from '@/utils/narration-playback'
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

/** The nearest ancestor that scrolls (overflow auto/scroll), whether or not it overflows now; null when none does. */
function scrollParent(element: Element): Element | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node
  }
  return null
}

/**
 * Brings `rect` to the middle of what the player card leaves visible. Does
 * nothing when no ancestor scrolls (the app page is never scrolled for it), or
 * for a few seconds after the reader scrolled by hand.
 */
export function keepInView(element: Element, rect: DOMRect, lastInputAt: number | null) {
  const scroller = scrollParent(element)
  if (!scroller || autoScrollPaused(Date.now(), lastInputAt)) return
  const view = scroller.getBoundingClientRect()
  const card = document.querySelector('[data-echo-card]')?.getBoundingClientRect()
  const covered = coveredByCard(view, card ?? null)
  const delta = scrollDelta(rect, view, covered)
  if (delta !== null) scroller.scrollTo({ top: scroller.scrollTop + delta, behavior: 'smooth' })
}

/** When the reader last scrolled or pressed a key in `root`: a wheel, touch or key press pauses auto-scroll; the player's own smooth scroll fires none of them. */
export function useReaderInput(root: RefObject<HTMLElement | null>) {
  const lastInputAt = useRef<number | null>(null)
  useEffect(() => {
    const container = root.current
    if (!container) return
    const note = () => (lastInputAt.current = Date.now())
    const events = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const
    events.forEach((name) => container.addEventListener(name, note, { passive: true }))
    return () => events.forEach((name) => container.removeEventListener(name, note))
  }, [root])
  return lastInputAt
}

export function useNarrationHighlight(root: RefObject<HTMLElement | null>, itemId: string) {
  const segment = usePlayingSegment(itemId)
  const resume = useRef<{ segment: number; next: number } | null>(null)
  const lastInputAt = useReaderInput(root)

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
    const segments = echoStore.get(itemId)?.meta.segments ?? []
    // A seek lands on the right copy of a repeated line, not the first one.
    const match = findSentence(
      nodes.map((n) => n.data),
      sentence,
      from,
      occurrenceBefore(segments, segment!)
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
    keepInView(nodes[match.start.node].parentElement ?? container, range.getBoundingClientRect(), lastInputAt.current)
  }, [root, itemId, segment])

  useEffect(() => () => {
    if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete(ECHO_HIGHLIGHT)
  }, [])
}
