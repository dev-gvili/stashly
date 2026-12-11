/**
 * Markdown parsing + metadata extraction.
 *
 * `extractMarkdownMetadata` is worker-compatible (pure string work, no DOM) and
 * mirrors `extractPdfMetadata` in `@/utils/pdf` — it returns a flat object that
 * maps onto the `Markdown` facet model. This metadata path stays dependency-free
 * (just counting/regex) so it runs safely inside the compute worker.
 *
 * Rendering, by contrast, is handled by `react-markdown` (remark-gfm +
 * rehype-sanitize) directly in `MarkdownStage` — a maintained, sanitized
 * pipeline rather than a hand-rolled HTML string. The only render-adjacent
 * helper kept here is `extractMarkdownHeadings`, which feeds the outline rail
 * and shares github-slugger with rehype-slug so the ids line up.
 */
import GithubSlugger from 'github-slugger'

const WORDS_PER_MINUTE = 200

// ---------------------------------------------------------------------------
// File-type detection
// ---------------------------------------------------------------------------

/** True for `.md` / `.markdown` files regardless of how the OS typed them. */
export function isMarkdownFile(file: { name: string; type?: string }): boolean {
  if (file.type === 'text/markdown' || file.type === 'text/x-markdown') return true
  return /\.(md|markdown|mdown|mkd)$/i.test(file.name)
}

export function isMarkdownName(
  name: string | null | undefined,
  mimeType?: string | null,
): boolean {
  if (mimeType === 'text/markdown' || mimeType === 'text/x-markdown') return true
  return !!name && /\.(md|markdown|mdown|mkd)$/i.test(name)
}

// ---------------------------------------------------------------------------
// Frontmatter
// ---------------------------------------------------------------------------

/**
 * Split a YAML-ish frontmatter block (delimited by leading `---`) from the body.
 * Only the simple `key: value` / `key: [a, b]` / `- item` shapes are parsed —
 * enough to surface title/author/tags/dates without pulling in a YAML lib.
 */
function splitFrontmatter(raw: string): {
  data: Record<string, string | string[]>
  body: string
  hasFrontmatter: boolean
} {
  const match = raw.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { data: {}, body: raw.replace(/^﻿/, ''), hasFrontmatter: false }

  const data: Record<string, string | string[]> = {}
  let currentKey: string | null = null
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim()) continue
    // `  - item` continuation of a list value
    const listItem = line.match(/^\s*-\s+(.*)$/)
    if (listItem && currentKey) {
      const prev = data[currentKey]
      const value = stripQuotes(listItem[1].trim())
      data[currentKey] = Array.isArray(prev) ? [...prev, value] : [value]
      continue
    }
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    currentKey = kv[1].toLowerCase()
    const rawValue = kv[2].trim()
    if (rawValue === '') {
      // value is an indented list on the following lines
      data[currentKey] = []
    } else if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      data[currentKey] = rawValue
        .slice(1, -1)
        .split(',')
        .map((s) => stripQuotes(s.trim()))
        .filter(Boolean)
    } else {
      data[currentKey] = stripQuotes(rawValue)
    }
  }

  return { data, body: raw.slice(match[0].length), hasFrontmatter: true }
}

function stripQuotes(s: string): string {
  return s.replace(/^["']|["']$/g, '')
}

function firstString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]?.trim() || undefined
  const v = value?.trim()
  return v || undefined
}

function toIsoDate(value: string | string[] | undefined): string | undefined {
  const v = firstString(value)
  if (!v) return undefined
  const date = new Date(v)
  return isNaN(date.getTime()) ? undefined : date.toISOString()
}

// ---------------------------------------------------------------------------
// Metadata extraction
// ---------------------------------------------------------------------------

export interface MarkdownDocumentMetadata {
  title?: string
  author?: string
  description?: string
  /** Comma-joined frontmatter tags (mirrors the Pdf facet's `keywords`). */
  tags?: string
  wordCount: number
  /** Estimated reading time in whole minutes (≥1 when there is any text). */
  readingTime: number
  headingCount: number
  linkCount: number
  imageCount: number
  codeBlockCount: number
  /** GitHub task-list items (`- [ ]` / `- [x]`). */
  taskCount: number
  hasFrontmatter: boolean
  /**
   * Plain-text body with markdown syntax stripped — feeds search indexing.
   *
   * Line breaks are preserved. They used to be collapsed along with every
   * other whitespace run, which cost search two locators at once: a hit could
   * report neither a line number (no lines survived to count) nor a section
   * (no heading boundaries survived to find), leaving every markdown result
   * unable to say where its match came from.
   */
  text: string
  /**
   * Heading boundaries as offsets into `text`, so a passage can name the
   * section it was cut from. Ordered by position.
   */
  sections: MarkdownSection[]
  /** ISO-8601 — kept as string so it serializes through FormData/postMessage. */
  docCreatedAt?: string
  docModifiedAt?: string
}

/** A heading and where its section starts in the stripped plain text. */
export interface MarkdownSection {
  title: string
  level: number
  /** Character offset into `MarkdownDocumentMetadata.text`. */
  start: number
}

/**
 * Extract document metadata (title, author, counts, reading time, …) matching
 * the `Markdown` facet model. Worker-compatible — pure string processing.
 */
export async function extractMarkdownMetadata(
  file: File,
): Promise<MarkdownDocumentMetadata | null> {
  try {
    const raw = await file.text()
    return parseMarkdownMetadata(raw)
  } catch (err) {
    console.error('[markdown] extractMarkdownMetadata failed:', err)
    return null
  }
}

/** Pure core — exported for unit tests. */
export function parseMarkdownMetadata(raw: string): MarkdownDocumentMetadata {
  const { data, body, hasFrontmatter } = splitFrontmatter(raw)

  // Strip fenced code so its contents don't pollute word/heading counts.
  const { withoutFences, codeBlockCount } = stripFencedCode(body)

  const headings = collectHeadings(body)
  const linkCount = countMatches(withoutFences, /(^|[^!])\[[^\]]+\]\([^)]+\)/g)
  const imageCount = countMatches(withoutFences, /!\[[^\]]*\]\([^)]+\)/g)
  const taskCount = countMatches(withoutFences, /^\s*[-*+]\s+\[[ xX]\]\s+/gm)

  const { text, sections } = toPlainText(withoutFences)
  const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0

  const fmTitle = firstString(data.title)
  const tags = Array.isArray(data.tags)
    ? data.tags.join(', ')
    : firstString(data.tags ?? data.keywords)

  return {
    title: fmTitle ?? headings[0]?.text,
    author: firstString(data.author ?? data.authors),
    description: firstString(data.description ?? data.summary ?? data.excerpt),
    tags: tags || undefined,
    wordCount,
    readingTime: wordCount > 0 ? Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE)) : 0,
    headingCount: headings.length,
    linkCount,
    imageCount,
    codeBlockCount,
    taskCount,
    hasFrontmatter,
    text,
    sections,
    docCreatedAt: toIsoDate(data.date ?? data.created ?? data.createdat),
    docModifiedAt: toIsoDate(data.updated ?? data.modified ?? data.lastmod),
  }
}

function countMatches(text: string, re: RegExp): number {
  return (text.match(re) ?? []).length
}

/**
 * Remove fenced code blocks (``` / ~~~) and report how many there were. Each
 * block leaves one blank line, as the page keeps the text before and after it
 * apart: without it a heading ran into the paragraph after its example.
 */
function stripFencedCode(body: string): {
  withoutFences: string
  codeBlockCount: number
} {
  const lines = body.split(/\r?\n/)
  const out: string[] = []
  let fence: string | null = null
  let codeBlockCount = 0
  for (const line of lines) {
    const open = line.match(/^\s*(```+|~~~+)/)
    if (fence) {
      if (open && line.trim().startsWith(fence)) fence = null
      continue
    }
    if (open) {
      fence = open[1].slice(0, 3)
      codeBlockCount++
      out.push('')
      continue
    }
    out.push(line)
  }
  return { withoutFences: out.join('\n'), codeBlockCount }
}

/** A reference definition, `[label]: url "title"`, which the page doesn't show. */
const REFERENCE_DEFINITION = /^ {0,3}\[([^\]]+)\]:\s*\S+(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*$/

/** Labels match case-insensitively and with runs of spaces as one. */
function referenceKey(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** The labels a document defines, so `[text][label]` reads as `text` only when the page links it. */
function referenceLabels(withoutFences: string): Set<string> {
  const labels = new Set<string>()
  for (const line of withoutFences.split(/\r?\n/)) {
    const def = line.match(REFERENCE_DEFINITION)
    if (def) labels.add(referenceKey(def[1]))
  }
  return labels
}

/** Raw HTML tags as CommonMark reads them; react-markdown (no rehype-raw) drops them from the page. */
const HTML_TAG =
  /<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>/y

/** Text without its HTML tags, keeping what sits between them. A scan, not a replace, so no tag is half removed. */
function withoutHtmlTags(text: string): string {
  let out = ''
  let at = 0
  for (let open = text.indexOf('<'); open !== -1; open = text.indexOf('<', open + 1)) {
    if (open < at) continue
    HTML_TAG.lastIndex = open
    const tag = HTML_TAG.exec(text)
    if (!tag) continue
    out += text.slice(at, open)
    at = open + tag[0].length
  }
  return out + text.slice(at)
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  shy: '', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', minus: '−',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»',
  times: '×', divide: '÷', middot: '·', bull: '•', deg: '°', plusmn: '±', micro: 'µ', sect: '§',
  para: '¶', euro: '€', pound: '£', yen: '¥', cent: '¢', larr: '←', rarr: '→', uarr: '↑',
  darr: '↓', harr: '↔', check: '✓',
}

/**
 * HTML character references decoded in one pass, as the page shows them.
 * Unknown names, and text like `R&D` that isn't a reference, stay as written.
 */
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, (ref, dec, hex, name) => {
    if (name) return NAMED_ENTITIES[name] ?? ref
    const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16)
    if (code > 0x10ffff) return ref
    return code === 0 || (code >= 0xd800 && code <= 0xdfff) ? '�' : String.fromCodePoint(code)
  })
}

/**
 * Markup the page resolves, outside inline code (which shows it as written):
 * reference links read as their text, raw HTML tags go, entities are decoded.
 */
/**
 * A line cut into text and inline code, alternating (code at odd indexes),
 * paired the way CommonMark pairs them: a run of backticks opens a span only
 * when a run of the same length closes it, and a backslash-escaped backtick
 * opens nothing. An unmatched run stays as text.
 */
function splitCodeSpans(line: string): string[] {
  const parts: string[] = []
  let textStart = 0
  let at = 0
  while (at < line.length) {
    if (line[at] === '\\') {
      at += 2
      continue
    }
    if (line[at] !== '`') {
      at++
      continue
    }
    let runEnd = at
    while (line[runEnd] === '`') runEnd++
    const fence = line.slice(at, runEnd)
    let close = runEnd
    let found = -1
    while ((close = line.indexOf(fence, close)) !== -1) {
      let closeEnd = close + fence.length
      if (line[closeEnd] !== '`') {
        found = close
        break
      }
      while (line[closeEnd] === '`') closeEnd++
      close = closeEnd
    }
    if (found === -1) {
      at = runEnd
      continue
    }
    parts.push(line.slice(textStart, at), line.slice(at, found + fence.length))
    at = textStart = found + fence.length
  }
  parts.push(line.slice(textStart))
  return parts
}

/** Inline code reduced to its content, spans paired as splitCodeSpans pairs them. */
function withoutCodeFences(line: string): string {
  return splitCodeSpans(line)
    .map((part, i) => (i % 2 === 1 ? part.replace(/^`+|`+$/g, '') : part))
    .join('')
}

function resolveInlineMarkup(line: string, references: ReadonlySet<string>): string {
  return splitCodeSpans(line)
    .map((part, i) => {
      if (i % 2 === 1) return part
      const linked = part.replace(/(!?)\[([^\]]+)\]\[([^\]]*)\]/g, (whole, bang, text: string, label: string) =>
        references.has(referenceKey(label || text)) ? (bang ? '' : text) : whole,
      )
      return decodeEntities(withoutHtmlTags(linked))
    })
    .join('')
}

/**
 * A line without its HTML comments: invisible in the rendered page, so never
 * read aloud. A comment opened here and closed on a later line loses the rest
 * of this line. One inside inline code is visible text, so a code span that
 * starts first is kept whole. Plain text search rather than a pattern, so
 * nothing is left half-matched.
 */
function withoutHtmlComments(line: string): string {
  let out = ''
  let at = 0
  for (let open = line.indexOf('<!--'); open !== -1; open = line.indexOf('<!--', at)) {
    const tick = line.indexOf('`', at)
    const tickEnd = tick === -1 || tick > open ? -1 : line.indexOf('`', tick + 1)
    if (tickEnd !== -1) {
      out += line.slice(at, tickEnd + 1)
      at = tickEnd + 1
      continue
    }
    out += line.slice(at, open)
    const close = line.indexOf('-->', open + 4)
    at = close === -1 ? line.length : close + 3
  }
  return out + line.slice(at)
}

/**
 * Strip markdown syntax from a single line, leaving readable prose.
 * `references` holds the document's defined labels (`referenceLabels`).
 */
function stripLineSyntax(rawLine: string, references: ReadonlySet<string> = new Set()): string {
  const definition = rawLine.match(REFERENCE_DEFINITION)
  if (definition && references.has(referenceKey(definition[1]))) return ''
  const linked = resolveInlineMarkup(withoutHtmlComments(rawLine), references)
    .replace(/^#{1,6}\s+/, '') // heading marker (the text itself is kept)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links → label
  return withoutCodeFences(linked) // inline code
    // Emphasis only where the marker opens and closes a word group: snake_case, 2*3*4 and file_names_like_this stay as written.
    .replace(/(?<!\w)([*~]{1,3})(?=\S)([^*~]*[^*~\s])\1(?!\w)/g, '$2')
    .replace(/(?<!\w)(_{1,3})(?=\S)([^_]*[^_\s])\1(?!\w)/g, '$2')
    .replace(/^\s{0,3}>\s?/, '') // blockquote marker
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '') // task marker
    .replace(/^\s*[-*+]\s+/, '') // list bullet
    .replace(/^\s*\d+\.\s+/, '') // ordered list
    .replace(/^\s*(?:---|\*\*\*|___)\s*$/, '') // horizontal rule
    .replace(/[ \t]+/g, ' ') // runs of spaces, but never newlines
    .trim()
}

/**
 * Strip markdown to readable plain text, keeping line structure and recording
 * where each heading's section begins.
 *
 * Done line by line rather than with whole-string regexes so the two outputs
 * stay in one coordinate space: `sections[i].start` is an offset into the
 * returned `text`, which is the same string that gets stored as
 * `Search.content` and split by `chunkText`. Computing headings separately
 * against the raw markdown would put them in a different coordinate space —
 * off by every character the stripping removes.
 */
function toPlainText(body: string): { text: string; sections: MarkdownSection[] } {
  const lines = body.split(/\r?\n/)
  const out: string[] = []
  const sections: MarkdownSection[] = []
  const references = referenceLabels(body)
  let offset = 0

  for (const line of lines) {
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    const clean = stripLineSyntax(line, references)
    if (heading) {
      const title = stripLineSyntax(heading[2], references)
      if (title) {
        sections.push({ title, level: heading[1].length, start: offset })
      }
    }
    out.push(clean)
    offset += clean.length + 1 // +1 for the newline `join` puts back
  }

  // Collapse runs of blank lines so the stored body isn't mostly whitespace,
  // without touching the single breaks that make line numbers meaningful.
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim()

  // The blank-line collapse shifts everything after it, so offsets are remapped
  // by locating each heading in the final text rather than trusting the running
  // count. Searching from the previous match keeps duplicate headings
  // ("## Notes" twice) in document order.
  let cursor = 0
  const remapped: MarkdownSection[] = []
  for (const section of sections) {
    const at = text.indexOf(section.title, cursor)
    if (at === -1) continue
    remapped.push({ ...section, start: at })
    cursor = at + section.title.length
  }

  return { text, sections: remapped }
}

/**
 * The indexed text's lines, each with the source line it came from: the same
 * steps `parseMarkdownMetadata` takes to build `Search.content` (frontmatter
 * dropped, each fenced code block left as one blank line, syntax stripped per line, runs of blank lines
 * collapsed to one, trimmed), replayed with the source line kept.
 *
 * A search hit's line counts that text, not the file, so this is how the
 * viewer turns "line 53" back into the line to show. `text` is the indexed
 * line itself, for finding the hit word on it.
 *
 * @example
 * markdownIndexLines('---\ntitle: x\n---\n# Intro\n\n\n\nBody')
 * // → [{ text: 'Intro', sourceLine: 4 }, { text: '', sourceLine: 5 }, { text: 'Body', sourceLine: 8 }]
 */
export function markdownIndexLines(raw: string): { text: string; sourceLine: number }[] {
  const fm = raw.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  const body = fm ? raw.slice(fm[0].length) : raw.replace(/^﻿/, '')
  const firstLine = fm ? (fm[0].match(/\n/g)?.length ?? 0) + 1 : 1

  const stripped: { text: string; sourceLine: number }[] = []
  const references = referenceLabels(stripFencedCode(body).withoutFences)
  let fence: string | null = null
  body.split(/\r?\n/).forEach((line, i) => {
    // Same fence rule as `stripFencedCode`, which leaves one blank line per block.
    const open = line.match(/^\s*(```+|~~~+)/)
    if (fence) {
      if (open && line.trim().startsWith(fence)) fence = null
      return
    }
    if (open) {
      fence = open[1].slice(0, 3)
      stripped.push({ text: '', sourceLine: firstLine + i })
      return
    }
    stripped.push({ text: stripLineSyntax(line, references), sourceLine: firstLine + i })
  })

  // `\n{3,}` → `\n\n` keeps one blank line of any run, then `trim()` drops
  // the blank lines at either end.
  const kept: { text: string; sourceLine: number }[] = []
  for (const line of stripped) {
    if (line.text === '' && (kept.length === 0 || kept[kept.length - 1].text === '')) continue
    kept.push(line)
  }
  while (kept.length > 0 && kept[kept.length - 1].text === '') kept.pop()
  return kept
}

// ---------------------------------------------------------------------------
// Rendering (for MarkdownStage)
// ---------------------------------------------------------------------------

export interface MarkdownHeading {
  level: number
  text: string
  id: string
}

/**
 * Outline of `#`..`######` headings (frontmatter and code fences ignored).
 * Slugs use github-slugger — the same algorithm `rehype-slug` applies to the
 * rendered HTML — so outline-rail ids match the heading element ids the stage
 * scrolls to.
 */
export function extractMarkdownHeadings(raw: string): MarkdownHeading[] {
  const { body } = splitFrontmatter(raw)
  const slugger = new GithubSlugger()
  return collectHeadings(body).map((h) => ({
    ...h,
    id: slugger.slug(h.text),
  }))
}

function collectHeadings(body: string): { level: number; text: string }[] {
  const lines = body.split(/\r?\n/)
  const headings: { level: number; text: string }[] = []
  let fence: string | null = null
  for (const line of lines) {
    const open = line.match(/^\s*(```+|~~~+)/)
    if (fence) {
      if (open && line.trim().startsWith(fence)) fence = null
      continue
    }
    if (open) {
      fence = open[1].slice(0, 3)
      continue
    }
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (m) headings.push({ level: m[1].length, text: m[2].trim() })
  }
  return headings
}

