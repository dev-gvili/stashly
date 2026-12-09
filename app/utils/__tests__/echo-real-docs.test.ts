/**
 * Echo reads the stored passages of a document back as text. These run the
 * real repo docs through the real indexing steps (`parseMarkdownMetadata`,
 * `chunkText`) and the real read-back (`textFromChunks`), no hand-built chunks.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseMarkdownMetadata } from '../markdown'
import { textFromChunks, splitSentences } from '../echo-text'
import { chunkText } from '@/services/search-actions'

const DOCS = join(process.cwd(), 'docs')
const files = readdirSync(DOCS).filter((f) => f.endsWith('.md'))

function indexed(file: string): string {
  return parseMarkdownMetadata(readFileSync(join(DOCS, file), 'utf8')).text
}

describe('Echo read-back of real docs', () => {
  it.each(files)('%s: chunks read back as the indexed text', (file) => {
    const text = indexed(file)
    const back = textFromChunks(chunkText(text).map((c) => ({ content: c.content, pageNum: c.pageNum, charStart: c.charStart })))
    expect(back.replace(/\s+/g, ' ').trim()).toBe(text.replace(/\s+/g, ' ').trim())
  })

  it('reads an HTML comment line as nothing, never joined to the heading after it', () => {
    const raw = readFileSync(join(DOCS, 'README.md'), 'utf8')
    const withComment = raw.replace(/^(#{1,6} .*)$/m, '<!-- vinktar:begin -->\n$1')
    const text = parseMarkdownMetadata(withComment).text
    expect(text).not.toContain('vinktar')
    expect(splitSentences(text).some((s) => s.includes('vinktar'))).toBe(false)
  })

  it('keeps a comment shown as inline code, which the page does show', () => {
    const raw = readFileSync(
      join(process.cwd(), '.claude/skills/stashly-ai-inference/SKILL.md'),
      'utf8',
    )
    expect(raw).toContain('(`<!-- like this -->`)')
    expect(parseMarkdownMetadata(raw).text).toContain('(<!-- like this -->) is page text')
  })
})
