import { describe, expect, it } from 'vitest'
import { findSentence, formatClock, segmentAt } from '../narration-playback'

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
