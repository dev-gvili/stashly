/**
 * Echo's text front end, pure: which language a document is read in, how it is
 * cut into chunks, and the token ids BlueV3 reads (a port of blue_onnx's
 * `ipa_text.py`, BlueTTS, MIT). G2P itself runs in `echo.worker.ts`.
 *
 * BlueV3 was trained on IPA passed through exactly `normalizeIpa` and on ids
 * wrapped in `<lang>` ... `</lang>` tags; a front end that differs reads worse
 * or gets wrong durations (BlueV3-onnx `frontend/FRONTEND.md`).
 */

/** Languages Echo reads. Others get no Listen button. */
export type EchoLanguage = 'he' | 'en'

/** BlueV3's chunk limit: ids per chunk, tags included (`tts.json` max_text_tokens). */
export const ECHO_MAX_CHUNK_TOKENS = 300

const HEBREW_LETTER = /[א-ת]/g
const LATIN_LETTER = /[A-Za-z]/g
const EN_STOPWORDS = new Set([
  'the', 'and', 'of', 'to', 'a', 'in', 'is', 'that', 'for', 'it', 'with', 'as', 'on', 'was', 'be', 'this', 'are', 'by', 'or', 'you', 'from', 'at', 'not', 'have', 'an', 'we', 'your', 'can', 'will',
])

/**
 * The language a text is read in, or null when Echo can't read it. Hebrew
 * wins at 30% of the letters (Hebrew prose is full of English names and terms);
 * otherwise English needs its common words to make up at least 8% of the words.
 */
export function detectEchoLanguage(text: string): EchoLanguage | null {
  const hebrew = text.match(HEBREW_LETTER)?.length ?? 0
  const latin = text.match(LATIN_LETTER)?.length ?? 0
  if (hebrew + latin === 0) return null
  if (hebrew / (hebrew + latin) >= 0.3) return 'he'
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  if (words.length === 0) return null
  const common = words.filter((w) => EN_STOPWORDS.has(w)).length
  return common / words.length >= 0.08 ? 'en' : null
}

const SENTENCE_END = /(?<=[.!?…׃]["'”’)\]]*)\s+/
const TABLE_RULE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/

/** A table row read as its cells: "| a | b |" → "a, b." An escaped `\|` is a pipe inside its cell. */
function tableRow(line: string): string | null {
  if (TABLE_RULE.test(line)) return null
  const cells = line.split(/(?<!\\)\|/).map((c) => c.replaceAll('\\|', '|').trim()).filter(Boolean)
  if (cells.length === 0) return null
  const row = cells.join(', ')
  return /[.!?…]$/.test(row) ? row : `${row}.`
}

/** Table rows, with or without the outer pipes: GFM knows a table by the rule under its header. */
function isTable(lines: string[]): boolean {
  if (lines.every((l) => l.startsWith('|'))) return true
  return lines.length >= 2 && lines[0].includes('|') && lines[1].includes('|') && TABLE_RULE.test(lines[1])
}

/**
 * Cuts text into the sentences Echo reads, one per chunk. A blank line ends a
 * paragraph; a single line break inside one is a space (indexed text keeps the
 * source's hard wraps); each Markdown table row is read as its cells. Never
 * cuts inside "3.5".
 */
export function splitSentences(text: string): string[] {
  const units: string[] = []
  for (const block of text.replace(/\r/g, '').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (lines.length === 0) continue
    if (isTable(lines)) {
      for (const line of lines) {
        const row = tableRow(line)
        if (row) units.push(row)
      }
      continue
    }
    units.push(...lines.join(' ').split(SENTENCE_END))
  }
  return units.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => /[\p{L}\p{N}]/u.test(s))
}

/**
 * Packs sentences into chunks whose tagged length (`cost`) stays within
 * `limit`. A sentence over the limit is cut at its last comma that fits, else
 * its last space, else hard.
 */
export function packChunks(sentences: string[], cost: (s: string) => number, limit = ECHO_MAX_CHUNK_TOKENS): string[] {
  const pieces = sentences.flatMap((s) => cutToFit(s, cost, limit))
  const chunks: string[] = []
  let current = ''
  for (const piece of pieces) {
    const joined = current ? `${current} ${piece}` : piece
    if (current && cost(joined) > limit) {
      chunks.push(current)
      current = piece
    } else current = joined
  }
  if (current) chunks.push(current)
  return chunks
}

function cutToFit(sentence: string, cost: (s: string) => number, limit: number): string[] {
  if (cost(sentence) <= limit) return [sentence]
  const out: string[] = []
  let rest = sentence
  while (cost(rest) > limit) {
    let cut = -1
    for (const mark of [',', ' ']) {
      for (let i = rest.indexOf(mark); i > 0; i = rest.indexOf(mark, i + 1)) {
        if (cost(rest.slice(0, i + 1).trim()) <= limit) cut = i + 1
        else break
      }
      if (cut > 0) break
    }
    if (cut <= 0) {
      cut = Math.max(1, Math.floor(rest.length / 2))
      while (cut > 1 && cost(rest.slice(0, cut)) > limit) cut = Math.floor(cut / 2)
    }
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out.filter(Boolean)
}

/** One piece of a chunk and the G2P that reads it. */
export interface EchoSpan {
  lang: EchoLanguage
  text: string
}

const LATIN = 'A-Za-z\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u024f'
const LATIN_WORD = `\\d*[${LATIN}][${LATIN}\\d]*(?:['’.\\-][${LATIN}\\d]+)*`
const LATIN_RUN = new RegExp(`${LATIN_WORD}(?:\\s+(?:${LATIN_WORD}|\\d+(?:[.,]\\d+)*(?![${LATIN}\\d])))*`, 'g')
const CAPS_TAIL = /(?<=[a-z])(?=[A-Z]{2,}(?![A-Za-z]))/g

/**
 * A Hebrew chunk with its runs of Latin words split out for the English G2P
 * (`tag_latin_runs`): RenikudPlus passes Latin letters through unread. Accents
 * are dropped and an all-capitals tail is split off ("ChatGPT" → "Chat GPT").
 */
export function splitLatinRuns(text: string, lang: EchoLanguage): EchoSpan[] {
  if (lang !== 'he') return [{ lang, text }]
  const spans: EchoSpan[] = []
  let last = 0
  for (const m of text.matchAll(LATIN_RUN)) {
    if (m.index! > last) spans.push({ lang: 'he', text: text.slice(last, m.index) })
    const run = m[0].normalize('NFD').replace(/\p{Mn}/gu, '').replace(CAPS_TAIL, ' ')
    spans.push({ lang: 'en', text: run })
    last = m.index! + m[0].length
  }
  if (last < text.length) spans.push({ lang: 'he', text: text.slice(last) })
  return spans
}

const EMOJI = /[\u{1f600}-\u{1f64f}\u{1f300}-\u{1f5ff}\u{1f680}-\u{1f6ff}\u{1f700}-\u{1f7ff}\u{1f780}-\u{1f7ff}\u{1f800}-\u{1f8ff}\u{1f900}-\u{1f9ff}\u{1fa00}-\u{1fa6f}\u{1fa70}-\u{1faff}☀-⛿✀-➿\u{1f1e6}-\u{1f1ff}]+/gu
const REPLACE: Record<string, string> = {
  '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'",
  '–': '-', '‑': '-', '—': '-', _: ' ', '[': ' ', ']': ' ', '|': ' ', '^': ' ', $: ' ',
}
const AFFRICATES: [RegExp, string][] = [
  [/t͡s|t͜s|ts(?=[^\p{L}\p{N}_]|$)/giu, 'ʦ'],
  [/t͡ʃ|t͜ʃ|tʃ/gi, 'ʧ'],
  [/d͡ʒ|d͜ʒ|dʒ/gi, 'ʤ'],
  [/d͡z|d͜z|dz/gi, 'ʣ'],
]
const TERMINAL = /[.!?;:,'"')\]}…。\\』】〉》›»]$/
const TAG = /<\/?\w+>/g

/** BlueV3's view of a G2P string (`normalize_ipa`): Hebrew gets ʁ, ɡ and /ts/ spelled `ts`. */
export function normalizeIpa(input: string, lang: EchoLanguage, finalPeriod = true): string {
  let text = input.trim().normalize('NFD').replace(EMOJI, '')
  for (const [k, v] of Object.entries(REPLACE)) text = text.split(k).join(v)
  text = text.replace(/[♥☆♡©]/g, '')
  for (const p of [',', '.', '!', '?', ';', ':', "'"]) text = text.split(` ${p}`).join(p)
  for (const q of ['""', "''", '``']) while (text.includes(q)) text = text.split(q).join(q[0])
  if (lang === 'he') text = text.replace(/r/g, 'ʁ').replace(/g/g, 'ɡ')
  for (const [pattern, ligature] of AFFRICATES) text = text.replace(pattern, ligature)
  if (lang === 'he') text = text.replace(/ʦ/g, 'ts')
  text = text.replace(/\s+/g, ' ').trim()
  if (finalPeriod && !TERMINAL.test(text)) text += '.'
  return text
}

/**
 * Token ids of `<lang>` + normalizeIpa(ipa) + `</lang>` (`encode_tagged`).
 * A symbol outside the vocabulary becomes `padId`, as in training.
 */
export function encodeTagged(ipa: string, lang: EchoLanguage, charToId: Record<string, number>, padId = 0): number[] {
  const text = normalizeIpa(ipa.replace(TAG, ''), lang)
  const id = (c: string) => {
    const v = charToId[c]
    if (v === undefined) throw new Error(`BlueV3 vocabulary has no "${c}" for its language tags`)
    return v
  }
  const head = ['<', ...lang, '>'].map(id)
  const tail = ['<', '/', ...lang, '>'].map(id)
  return [...head, ...Array.from(text, (c) => charToId[c] ?? padId), ...tail]
}

/** The ids a chunk costs without a vocabulary (`tagged_len`). */
export function taggedLength(ipa: string, lang: EchoLanguage): number {
  return Array.from(normalizeIpa(ipa.replace(TAG, ''), lang)).length + 2 * lang.length + 5
}

/** Scales `audio` in place so its peak is at most `limit` (`limit_peak`); never boosts. */
export function limitPeak(audio: Float32Array, limit = 0.95): Float32Array {
  let peak = 0
  for (const v of audio) {
    if (!Number.isFinite(v)) return audio
    peak = Math.max(peak, Math.abs(v))
  }
  if (peak > limit && peak > 1e-9) {
    const gain = limit / peak
    for (let i = 0; i < audio.length; i++) audio[i] *= gain
  }
  return audio
}

/** One stored search passage: `charStart` counts from the start of its page (or the document when `pageNum` is null). */
export interface IndexedChunk {
  content: string
  pageNum: number | null
  charStart: number
}

/**
 * How much of a passage's start repeats the end of the text so far. A stored
 * passage is trimmed but its `charStart` is not, so `end - charStart` can be a
 * few characters too long and would drop real letters ("code-viewer.md" read
 * "code-viewer.d"). The longest start that really repeats the text's end,
 * within a little of that estimate, is the overlap.
 */
function overlapLength(text: string, content: string, estimate: number): number {
  if (estimate <= 0) return 0
  for (let k = Math.min(content.length, text.length, estimate + 16); k > 0; k--) {
    if (text.endsWith(content.slice(0, k))) return k
  }
  return 0
}

/**
 * The document's text rebuilt from its search passages, which overlap (by
 * 250 characters today): each passage contributes only what lies past the
 * previous one's end. Pages are joined with a line break, so a sentence never
 * runs across a page boundary.
 */
export function textFromChunks(chunks: readonly IndexedChunk[]): string {
  const pages = new Map<number, IndexedChunk[]>()
  for (const chunk of chunks) {
    const page = chunk.pageNum ?? 0
    pages.set(page, [...(pages.get(page) ?? []), chunk])
  }
  const out: string[] = []
  for (const page of [...pages.keys()].sort((a, b) => a - b)) {
    let text = ''
    let end = 0
    for (const chunk of pages.get(page)!.sort((a, b) => a.charStart - b.charStart)) {
      // A gap between passages (trimmed whitespace) must not glue the words on either side.
      if (text && chunk.charStart > end && !/\s$/.test(text)) text += ' '
      const skip = overlapLength(text, chunk.content, end - chunk.charStart)
      if (skip < chunk.content.length) text += chunk.content.slice(skip)
      end = Math.max(end, chunk.charStart + chunk.content.length)
    }
    if (text.trim()) out.push(text)
  }
  return out.join('\n')
}
