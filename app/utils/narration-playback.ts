/** Pure helpers for Echo's player. */

/** The index of the sentence playing at `seconds`, or null before the first / after the end. */
export function segmentAt(segments: readonly { start: number; end: number }[], seconds: number): number | null {
  let found: number | null = null
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].start > seconds) break
    found = i
  }
  if (found === null) return null
  // In the 0.1 s gap after a sentence, it is still the one being read.
  const next = segments[found + 1]
  if (!next && seconds > segments[found].end + 0.5) return null
  return found
}

/** m:ss, or h:mm:ss from an hour. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** A place in a list of text nodes: which node, and the character offset inside it. */
export interface TextPoint {
  node: number
  offset: number
}

/** Where `needle` sits across `texts`, matched with whitespace collapsed; `from` resumes after an earlier match. */
export interface TextMatch {
  start: TextPoint
  end: TextPoint
  /** Index into the collapsed text just past the match, to resume from. */
  next: number
  /** Only part of the sentence matched (a table row's first cell, or its opening). */
  partial: boolean
}

function collapse(texts: readonly string[]): { text: string; points: TextPoint[] } {
  let text = ''
  const points: TextPoint[] = []
  let space = true
  texts.forEach((t, node) => {
    for (let offset = 0; offset < t.length; offset++) {
      const c = t[offset]
      if (/\s/.test(c)) {
        if (space) continue
        space = true
        text += ' '
      } else {
        space = false
        text += c
      }
      points.push({ node, offset })
    }
  })
  return { text, points }
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
/** Letters and digits only: inline code splits a cell into several text nodes, so separators can't be compared. */
const lettersOnly = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * Finds a narrated sentence in the rendered document's text nodes. Tries the
 * whole sentence, then (for a table row Echo read as "cell, cell.") its first
 * cell, then its first 60 characters, since rendering can differ from the
 * indexed text after that. Null when none is found.
 */
export function findSentence(texts: readonly string[], sentence: string, from = 0, occurrence = 0): TextMatch | null {
  const { text, points } = collapse(texts)
  const whole = squash(sentence)
  const bare = whole.replace(/[.!?…]$/, '')
  const candidates = [whole, bare, whole.split(', ')[0], whole.slice(0, 60)].filter((c, i, a) => c.length >= 3 && a.indexOf(c) === i)
  const clause = whole.split(', ')[0]
  // A first clause stands for a table row only as a whole cell whose following cells read the rest of the row: "Page" inside "Pages were…", or the first cell of another table's header, is neither a match nor a copy to count.
  const rest = lettersOnly(bare.slice(clause.length + 2))
  const rowContinues = (node: number) => {
    let read = ''
    for (let j = node + 1; j < texts.length && read.length < rest.length; j++) read += lettersOnly(texts[j])
    return read === rest
  }
  const accepts = (needle: string, i: number, at: number) => {
    if (!(i > 0 && needle !== bare && needle === clause)) return true
    const first = points[at]
    const last = points[at + needle.length - 1]
    return first.node === last.node && squash(texts[first.node]) === needle && rowContinues(first.node)
  }
  /** The `skip`th accepted match at or after `start`, or -1. */
  const nth = (needle: string, i: number, start: number, skip: number) => {
    let at = text.indexOf(needle, start)
    for (let n = 0; at >= 0; at = text.indexOf(needle, at + 1)) {
      if (!accepts(needle, i, at)) continue
      if (n++ === skip) return at
    }
    return -1
  }
  for (const [i, needle] of candidates.entries()) {
    let at = nth(needle, i, from, from > 0 ? 0 : occurrence)
    if (at < 0 && from > 0) at = nth(needle, i, 0, occurrence)
    if (at < 0) continue
    const last = points[at + needle.length - 1]
    const partial = i > 0 && needle !== bare
    return { start: points[at], end: { node: last.node, offset: last.offset + 1 }, next: at + needle.length, partial }
  }
  return null
}

/** How many earlier sentences read exactly like the one at `index`: which copy of a repeated line it is. */
export function occurrenceBefore(segments: readonly { text: string }[], index: number): number {
  const own = squash(segments[index]?.text ?? '')
  let count = 0
  for (let i = 0; i < index; i++) if (squash(segments[i].text) === own) count++
  return count
}

/** The sentence the document should highlight: the one playing, or paused mid-way; none before the first play or after the end. */
export function highlightSegment(state: {
  segments: readonly { start: number; end: number }[]
  time: number
  playing: boolean
  ended: boolean
}): number | null {
  if (state.ended || (!state.playing && state.time <= 0)) return null
  return segmentAt(state.segments, state.time)
}

/** Reader input pauses auto-scroll for this long. */
export const AUTO_SCROLL_PAUSE_MS = 4000

export function autoScrollPaused(now: number, lastInputAt: number | null): boolean {
  return lastInputAt !== null && now - lastInputAt < AUTO_SCROLL_PAUSE_MS
}

/**
 * How far to scroll (added to `scrollTop`) to bring `rect` into the middle of
 * the part of `view` the player card leaves visible; null when it is already
 * there. `covered` is how much of the view's bottom the card hides.
 */
/** How much of `view`'s bottom the player card hides: everything from the card's top edge down, its gap below included. */
export function coveredByCard(view: { top: number; bottom: number }, card: { top: number } | null): number {
  if (!card) return 0
  return Math.max(0, view.bottom - Math.max(view.top, card.top))
}

export function scrollDelta(rect: { top: number; bottom: number; height: number }, view: { top: number; height: number }, covered: number): number | null {
  const visible = Math.max(0, view.height - covered)
  if (rect.top >= view.top + 24 && rect.bottom <= view.top + visible - 16) return null
  return rect.top - view.top - visible / 2 + rect.height / 2
}

/** Identifies a narration across revalidations: a signed link changes every time, the narration does not. */
export function narrationKey(n: { source: string; meta: { createdAt: string; voice: string } }): string {
  return `${n.source}:${n.meta.createdAt}:${n.meta.voice}`
}

/** What the player does when its audio fails to load: a saved narration gets one fresh link, then the failure is shown. */
export function audioErrorAction(source: 'made' | 'saved', alreadyRefreshed: boolean): 'refresh' | 'fail' {
  return source === 'saved' && !alreadyRefreshed ? 'refresh' : 'fail'
}

/** Where to continue after the audio's link is swapped: the old position, kept inside the audio. */
export function resumePosition(time: number, duration: number): number {
  if (!Number.isFinite(time) || time < 0) return 0
  return Number.isFinite(duration) && duration > 0 ? Math.min(time, duration) : time
}
