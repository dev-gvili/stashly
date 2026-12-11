/**
 * Line structure and section offsets in the indexed markdown body.
 *
 * These two outputs have to agree on one coordinate space: `text` is what gets
 * stored as `Search.content` and split by `chunkText`, and `sections[i].start`
 * is an offset into that same string. If they drift, a passage gets labelled
 * with the wrong heading — a locator that is confidently wrong, which is worse
 * than none at all.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { markdownIndexLines, parseMarkdownMetadata } from '../markdown'
import { assignChunkSections, chunkText } from '@/services/search-actions'

const DOC = `# Title

Intro paragraph about refunds.

## Why chunk?

Single-vector-per-document was rejected.

### Details

More on the rationale here.

## Architecture

The pipeline has three stages.
`

describe('parseMarkdownMetadata — line structure', () => {
  it('keeps line breaks, so a line number can be counted', () => {
    const { text } = parseMarkdownMetadata(DOC)
    expect(text).toContain('\n')
  })

  it('strips heading markers while keeping the heading text', () => {
    const { text } = parseMarkdownMetadata(DOC)
    expect(text).toContain('Why chunk?')
    expect(text).not.toContain('## ')
  })

  it('collapses blank-line runs without collapsing single breaks', () => {
    const { text } = parseMarkdownMetadata('a\n\n\n\n\nb')
    expect(text).toBe('a\n\nb')
  })

  it('still counts words with newlines preserved', () => {
    const { wordCount } = parseMarkdownMetadata(DOC)
    expect(wordCount).toBeGreaterThan(15)
  })
})

describe('parseMarkdownMetadata — sections', () => {
  it('records every heading in document order', () => {
    const { sections } = parseMarkdownMetadata(DOC)
    expect(sections.map((s) => s.title)).toEqual([
      'Title',
      'Why chunk?',
      'Details',
      'Architecture',
    ])
  })

  it('records the heading level', () => {
    const { sections } = parseMarkdownMetadata(DOC)
    expect(sections.map((s) => s.level)).toEqual([1, 2, 3, 2])
  })

  // The whole contract: an offset into `text`, not into the raw markdown.
  it('points at the heading inside the stripped text', () => {
    const { text, sections } = parseMarkdownMetadata(DOC)
    for (const section of sections) {
      expect(text.slice(section.start, section.start + section.title.length)).toBe(
        section.title
      )
    }
  })

  it('keeps duplicate headings in document order', () => {
    const { text, sections } = parseMarkdownMetadata(
      '## Notes\n\nfirst\n\n## Notes\n\nsecond\n'
    )
    expect(sections).toHaveLength(2)
    expect(sections[0].start).toBeLessThan(sections[1].start)
    expect(text.slice(sections[1].start, sections[1].start + 5)).toBe('Notes')
  })

  it('returns no sections for a document without headings', () => {
    expect(parseMarkdownMetadata('just prose, no headings').sections).toEqual([])
  })
})

describe('assignChunkSections', () => {
  it('labels each chunk with the last heading that opened before it', () => {
    const chunks = [
      { content: 'a', charStart: 0, charEnd: 10, pageNum: null },
      { content: 'b', charStart: 50, charEnd: 60, pageNum: null },
      { content: 'c', charStart: 200, charEnd: 210, pageNum: null },
    ]
    const sections = [
      { title: 'Title', start: 0 },
      { title: 'Why chunk?', start: 40 },
      { title: 'Architecture', start: 150 },
    ]
    expect(assignChunkSections(chunks, sections).map((c) => c.section)).toEqual([
      'Title',
      'Why chunk?',
      'Architecture',
    ])
  })

  it('leaves a chunk before the first heading unlabelled', () => {
    const chunks = [{ content: 'a', charStart: 0, charEnd: 10, pageNum: null }]
    const sections = [{ title: 'Later', start: 100 }]
    expect(assignChunkSections(chunks, sections)[0].section).toBeNull()
  })

  it('returns chunks untouched when the document has no headings', () => {
    const chunks = [{ content: 'a', charStart: 0, charEnd: 10, pageNum: null }]
    expect(assignChunkSections(chunks, [])).toEqual(chunks)
  })

  // End to end over the real chunker: every chunk that lands inside a section
  // must name it, or a markdown result silently loses its locator again.
  it('labels real chunks cut from a real document', () => {
    const body = `# Guide\n\n${'Intro prose. '.repeat(120)}\n\n## Refunds\n\n${'Refund policy text. '.repeat(120)}`
    const { text, sections } = parseMarkdownMetadata(body)
    const chunks = assignChunkSections(chunkText(text), sections)

    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((c) => c.section != null)).toBe(true)
    expect(chunks.at(-1)?.section).toBe('Refunds')
  })
})

describe('markdownIndexLines', () => {
  const NL = String.fromCharCode(10)

  it('replays the indexed text line for line, with source lines', () => {
    const raw = ['---', 'title: x', '---', '# Intro', '', '', '', 'Body **bold**', '```ts', 'const a = 1', '```', '- item', ''].join(NL)
    const lines = markdownIndexLines(raw)
    expect(lines.map((l) => l.text).join(NL)).toBe(parseMarkdownMetadata(raw).text)
    expect(lines).toEqual([
      { text: 'Intro', sourceLine: 4 },
      { text: '', sourceLine: 5 },
      { text: 'Body bold', sourceLine: 8 },
      // The code block leaves one blank line: the page shows the paragraph and the list apart.
      { text: '', sourceLine: 9 },
      { text: 'item', sourceLine: 12 },
    ])
  })

  it('agrees with the indexer on real documents', () => {
    for (const name of ['docs/semantic-search.md', 'docs/search.md', 'docs/code-viewer.md', 'CLAUDE.md']) {
      const raw = readFileSync(name, 'utf8')
      expect(markdownIndexLines(raw).map((l) => l.text).join(NL), name).toBe(parseMarkdownMetadata(raw).text)
    }
  })

  it('points each indexed line at the source line holding the same words', () => {
    const raw = readFileSync('docs/semantic-search.md', 'utf8')
    const source = raw.split(/\r?\n/)
    for (const line of markdownIndexLines(raw).filter((l) => l.text.length > 20).slice(0, 40)) {
      // A plain word from the line: link targets and markup differ, words don't.
      const word = line.text.split(' ').find((w) => /^[A-Za-z]{5,}$/.test(w))
      if (word) expect(source[line.sourceLine - 1].replace(/[*_~`]/g, '')).toContain(word)
    }
  })
})

describe('markdownIndexLines — emphasis markers', () => {
  const text = (raw: string) => markdownIndexLines(raw).map((l) => l.text).join('\n')
  it('keeps underscores and asterisks inside words', () => {
    expect(text('See data_profile_stashly and 2*3*4 for details.')).toBe('See data_profile_stashly and 2*3*4 for details.')
  })
  it('still strips real emphasis', () => {
    expect(text('This is **bold**, _italic_ and ~~gone~~.')).toBe('This is bold, italic and gone.')
  })
})

// Spoken and indexed text should hold what the reader sees: react-markdown (no rehype-raw)
// decodes entities, drops raw HTML, and resolves reference links against their definitions.
describe('markdownIndexLines — markup the page does not show', () => {
  const text = (raw: string) => markdownIndexLines(raw).map((l) => l.text).join('\n')

  it('decodes HTML entities outside code', () => {
    expect(text('Fish &amp; chips &#91;1&#93;&nbsp;now &quot;hot&quot; &#x2014; &copy;')).toBe('Fish & chips [1] now "hot" — ©')
  })
  it('leaves an entity inside inline code as written, as the page shows it', () => {
    expect(text('Write `&amp;` for a literal ampersand.')).toBe('Write &amp; for a literal ampersand.')
  })
  it('leaves text that is not an entity alone', () => {
    expect(text('R&D and AT&T cost &5;')).toBe('R&D and AT&T cost &5;')
  })

  it('drops raw HTML tags and keeps the text between them', () => {
    expect(text('<sub>Audit: 13/13 sections</sub>')).toBe('Audit: 13/13 sections')
    expect(text('<img src="logo.svg" alt="Stashly logo" width="120">')).toBe('')
    expect(text('End with "Ready to continue with <next step>?"')).toBe('End with "Ready to continue with ?"')
  })
  it('keeps a tag shown as inline code, and comparisons that are not tags', () => {
    expect(text('Use `<Link relative="path">` here.')).toBe('Use <Link relative="path"> here.')
    expect(text('When a < b and c > d, or x <- y.')).toBe('When a < b and c > d, or x <- y.')
  })
  it('pairs code spans the way the page does, so a stray backtick run does not swallow a tag in code', () => {
    // An unmatched ``` is literal text; `<pre>` is still inline code, so the page shows it.
    expect(text('A ```mermaid fence. `MarkdownPre` stops it at the `<pre>` level.')).toContain('at the <pre> level.')
    // An escaped backtick opens nothing, so the next span starts at the following backtick.
    expect(text('Cell \\`x and `<b>` here.')).toContain('<b> here.')
  })

  it('reads a reference link as its label and its definition as nothing', () => {
    const raw = ['See [the docs][d] and [Prisma][].', '', '[d]: https://example.com/docs "The docs"', '[prisma]: <https://prisma.io>'].join('\n')
    expect(text(raw)).toBe('See the docs and Prisma.')
  })
  it('leaves brackets alone when no definition matches', () => {
    expect(text('Name hooks use[Feature][Noun] (e.g. useFolderSearch).')).toBe('Name hooks use[Feature][Noun] (e.g. useFolderSearch).')
  })

  it('keeps the text on either side of a code block apart', () => {
    const raw = ['### 2. Barrel re-exports', '```bash', 'cat app/machines/index.ts', '```', 'If the file is re-exported from a barrel, it breaks.'].join('\n')
    expect(text(raw)).toBe('Barrel re-exports\n\nIf the file is re-exported from a barrel, it breaks.')
    expect(parseMarkdownMetadata(raw).text).toBe(text(raw))
  })
})
