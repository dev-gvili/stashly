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

/**
 * Finds a narrated sentence in the rendered document's text nodes. Tries the
 * whole sentence, then (for a table row Echo read as "cell, cell.") its first
 * cell, then its first 60 characters, since rendering can differ from the
 * indexed text after that. Null when none is found.
 */
export function findSentence(texts: readonly string[], sentence: string, from = 0): TextMatch | null {
  const { text, points } = collapse(texts)
  const whole = squash(sentence)
  const candidates = [whole, whole.replace(/[.!?…]$/, ''), whole.split(', ')[0], whole.slice(0, 60)].filter((c, i, a) => c.length >= 3 && a.indexOf(c) === i)
  for (const [i, needle] of candidates.entries()) {
    let at = text.indexOf(needle, from)
    if (at < 0 && from > 0) at = text.indexOf(needle)
    if (at < 0) continue
    const last = points[at + needle.length - 1]
    const partial = i > 0 && needle !== whole.replace(/[.!?…]$/, '')
    return { start: points[at], end: { node: last.node, offset: last.offset + 1 }, next: at + needle.length, partial }
  }
  return null
}
