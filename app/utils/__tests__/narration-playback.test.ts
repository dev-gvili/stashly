import { describe, expect, it } from 'vitest'
import { audioErrorAction, autoScrollPaused, coveredByCard, narrationKey, resumePosition, findSentence, formatClock, highlightSegment, occurrenceBefore, scrollDelta, segmentAt } from '../narration-playback'

const segments = [
  { start: 0, end: 4.6 },
  { start: 4.7, end: 9.71 },
  { start: 9.81, end: 14.76 },
]

describe('segmentAt', () => {
  it('finds the sentence playing, holding it through the gap after it', () => {
    expect(segmentAt(segments, 0)).toBe(0)
    expect(segmentAt(segments, 4.65)).toBe(0)
    expect(segmentAt(segments, 4.7)).toBe(1)
    expect(segmentAt(segments, 14)).toBe(2)
  })
  it('is null past the end and for no sentences', () => {
    expect(segmentAt(segments, 20)).toBeNull()
    expect(segmentAt([], 1)).toBeNull()
  })
})

describe('formatClock', () => {
  it('writes m:ss, and h:mm:ss from an hour', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(192.7)).toBe('3:12')
    expect(formatClock(3725)).toBe('1:02:05')
    expect(formatClock(Number.NaN)).toBe('0:00')
  })
})

describe('findSentence', () => {
  // Text nodes as the Markdown stage renders docs/README.md: inline code splits a sentence across nodes.
  const nodes = ['Stashly docs', 'How the code works, one page per subsystem. Day-to-day conventions are in ', 'CLAUDE.md', ' and the skills in ', '.claude/skills/', '. Pages were last checked against ', 'main', ' on 2026-11-12.', 'Page', 'What it covers', 'project-overview.md', 'The stack, how a request flows']

  it('matches a sentence across inline nodes, whitespace collapsed', () => {
    const m = findSentence(nodes, 'Day-to-day conventions are in CLAUDE.md and the skills in .claude/skills/.')
    expect(m?.start).toEqual({ node: 1, offset: 44 })
    expect(m?.end).toEqual({ node: 5, offset: 1 })
    expect(m?.partial).toBe(false)
  })
  it('finds a table row read as cells by its first cell', () => {
    const row = findSentence(nodes, 'project-overview.md, The stack, how a request flows.')
    expect(row?.start).toEqual({ node: 10, offset: 0 })
    expect(row?.partial).toBe(true)
  })
  it('resumes after the previous match, and wraps to the start when needed', () => {
    const first = findSentence(nodes, 'Stashly docs')!
    expect(findSentence(nodes, 'Stashly docs', first.next)?.start).toEqual({ node: 0, offset: 0 })
  })
  it('is null for text that is not there', () => {
    expect(findSentence(nodes, 'Nothing like this appears in the document.')).toBeNull()
  })
})

describe('findSentence — wrong-place and repeated matches', () => {
  it('does not paint a first clause that only appears inside another sentence', () => {
    // The rendered text differs from the indexed sentence, so only its first clause could match.
    const nodes = ['However, we left early.', 'Page two', 'However (see [1]) the cache is cold.']
    expect(findSentence(nodes, 'However, the cache is cold.')).toBeNull()
  })
  it('still paints a table row by its first cell', () => {
    const nodes = ['However, we left early.', 'cache', 'The cache is cold']
    expect(findSentence(nodes, 'cache, The cache is cold.')?.start).toEqual({ node: 1, offset: 0 })
  })
  it('lands on the Nth copy of a repeated line when searching from the start', () => {
    const nodes = ['Yes.', 'Something in between', 'Yes.']
    expect(findSentence(nodes, 'Yes.', 0, 1)?.start).toEqual({ node: 2, offset: 0 })
    expect(findSentence(nodes, 'Yes.', 0, 0)?.start).toEqual({ node: 0, offset: 0 })
  })
})

describe('occurrenceBefore', () => {
  it('counts earlier sentences with the same text, whitespace collapsed', () => {
    const segs = [{ text: 'Yes.' }, { text: 'No.' }, { text: 'Yes. ' }, { text: 'Yes.' }]
    expect(occurrenceBefore(segs, 0)).toBe(0)
    expect(occurrenceBefore(segs, 2)).toBe(1)
    expect(occurrenceBefore(segs, 3)).toBe(2)
    expect(occurrenceBefore(segs, 1)).toBe(0)
  })
})

describe('highlightSegment', () => {
  const at = (time: number, playing: boolean, ended = false) => highlightSegment({ segments, time, playing, ended })
  it('follows playback and a pause mid-way, but not a narration that was never started', () => {
    expect(at(0, false)).toBeNull()
    expect(at(0, true)).toBe(0)
    expect(at(10, false)).toBe(2)
  })
  it('clears at the end of the audio', () => {
    expect(at(14.76, false, true)).toBeNull()
  })
})

describe('scrollDelta', () => {
  const view = { top: 0, height: 500 }
  it('leaves a sentence that is in the visible part alone', () => {
    expect(scrollDelta({ top: 100, bottom: 120, height: 20 }, view, 0)).toBeNull()
  })
  it('centres the sentence above the player card, not behind it', () => {
    // The card covers the bottom 300 px, so the visible part is 0–200 and its middle is 100.
    expect(scrollDelta({ top: 350, bottom: 370, height: 20 }, view, 300)).toBe(260)
  })
  it('scrolls a sentence that sits under the card', () => {
    expect(scrollDelta({ top: 250, bottom: 270, height: 20 }, view, 300)).not.toBeNull()
  })
})

describe('autoScrollPaused', () => {
  it('holds back for a few seconds after the reader scrolled', () => {
    expect(autoScrollPaused(10_000, 8_000)).toBe(true)
    expect(autoScrollPaused(20_000, 8_000)).toBe(false)
    expect(autoScrollPaused(1_000, null)).toBe(false)
  })
})

describe('findSentence — repeated table rows', () => {
  // Two tables share a header row; "Pages" in running text must not count as a copy of the cell "Page".
  const nodes = ['Pages were last checked on main.', 'Page', 'What it covers', 'a.md', 'Page', 'What it covers']
  it('lands on each copy of a row by its whole first cell', () => {
    expect(findSentence(nodes, 'Page, What it covers.', 0, 0)?.start).toEqual({ node: 1, offset: 0 })
    expect(findSentence(nodes, 'Page, What it covers.', 0, 1)?.start).toEqual({ node: 4, offset: 0 })
  })
})

describe('coveredByCard', () => {
  it('counts everything from the card top to the bottom of the view, its gap included', () => {
    expect(coveredByCard({ top: 0, bottom: 500 }, { top: 200 })).toBe(300)
  })
  it('is zero without a card or when the card is below the view', () => {
    expect(coveredByCard({ top: 0, bottom: 500 }, null)).toBe(0)
    expect(coveredByCard({ top: 0, bottom: 500 }, { top: 700 })).toBe(0)
  })
})

describe('findSentence — rows that share a first cell', () => {
  // Four tables all open with a "Page" cell; only the whole row says which one is being read.
  const nodes = ['Page', 'What it covers', 'a.md', 'Docs', 'Page', 'What it is', 'b.md', 'Notes']
  it('matches the whole row, not just its first cell', () => {
    expect(findSentence(nodes, 'Page, What it is.')?.start).toEqual({ node: 4, offset: 0 })
    expect(findSentence(nodes, 'Page, What it covers.')?.start).toEqual({ node: 0, offset: 0 })
  })
  it('finds nothing when no row has those cells', () => {
    expect(findSentence(nodes, 'Page, What it never says.')).toBeNull()
  })
  it('reads a cell that inline code splits into several text nodes', () => {
    // docs/README.md as the Markdown stage renders it.
    const readme = ['project-overview.md', 'The layout of ', 'app/', ', the data model', 'notifications-sse.md', 'Postgres ', 'NOTIFY', ' → ', 'LISTEN', ' bridge']
    expect(findSentence(readme, 'project-overview.md, The layout of app/, the data model.')?.start).toEqual({ node: 0, offset: 0 })
    expect(findSentence(readme, 'notifications-sse.md, Postgres NOTIFY → LISTEN bridge.')?.start).toEqual({ node: 4, offset: 0 })
  })
  it('does not stop inside a longer cell', () => {
    expect(findSentence(['Page', 'What it is not', 'Page', 'What it is'], 'Page, What it is.')?.start).toEqual({ node: 2, offset: 0 })
  })
})

describe('narrationKey', () => {
  const n = (audioUrl: string) => ({ source: 'saved' as const, audioUrl, meta: { createdAt: '2026-12-07T10:00:00Z', voice: 'noa' } })
  it('does not change when the same narration is signed again', () => {
    expect(narrationKey(n('https://s3/a?sig=1'))).toBe(narrationKey(n('https://s3/a?sig=2')))
  })
  it('changes for another narration or voice', () => {
    expect(narrationKey({ ...n('x'), meta: { createdAt: '2026-12-08T10:00:00Z', voice: 'noa' } })).not.toBe(narrationKey(n('x')))
    expect(narrationKey({ ...n('x'), meta: { createdAt: '2026-12-07T10:00:00Z', voice: 'adam' } })).not.toBe(narrationKey(n('x')))
  })
})

describe('audioErrorAction', () => {
  it('asks for a fresh link once for a saved narration, then reports the failure', () => {
    expect(audioErrorAction('saved', false)).toBe('refresh')
    expect(audioErrorAction('saved', true)).toBe('fail')
  })
  it('reports the failure at once for a narration made in this tab', () => {
    expect(audioErrorAction('made', false)).toBe('fail')
  })
})

describe('resumePosition', () => {
  it('keeps the place across a new link, kept inside the audio', () => {
    expect(resumePosition(42.5, 100)).toBe(42.5)
    expect(resumePosition(120, 100)).toBe(100)
    expect(resumePosition(-1, 100)).toBe(0)
    expect(resumePosition(Number.NaN, 100)).toBe(0)
  })
})
