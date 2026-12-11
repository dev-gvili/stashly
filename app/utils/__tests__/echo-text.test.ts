import { describe, expect, it } from 'vitest'
import {
  detectEchoLanguage,
  encodeTagged,
  limitPeak,
  normalizeIpa,
  packChunks,
  splitLatinRuns,
  splitSentences,
  taggedLength,
  textFromChunks,
} from '../echo-text'

// Expected values come from blue_onnx's ipa_text.py (BlueTTS main, 7 Dec 2026)
// run on the same input; the IPA is real RenikudPlus and eSpeak output from the
// Echo spike.
const PARITY: [string, 'he' | 'en', string, number][] = [
  ['ʃalˈom ʔolˈam, zˈehu mivχˈan katsˈaʁ ʃˈel hakʁaʔˈat mismaχˈim beʔivʁˈit.', 'he', 'ʃalˈom ʔolˈam, zˈehu mivχˈan katsˈaʁ ʃˈel hakʁaʔˈat mismaχˈim beʔivʁˈit.', 81],
  ['hakˈovets niʃmˈaʁ batikijˈa hapʁatˈit ʃelχˈa veʔˈaf ʔeχˈad ʔaχˈeʁ lˈo jaχˈol liʁʔˈot ʔotˈo.', 'he', 'hakˈovets niʃmˈaʁ batikijˈa hapʁatˈit ʃelχˈa veʔˈaf ʔeχˈad ʔaχˈeʁ lˈo jaχˈol liʁʔˈot ʔotˈo.', 100],
  ['stˈæʃli tˈɜːnz ˌɛni dˈɑːkjuːmənt ˌɪntʊ ˈɔːdɪˌoʊ wˈʌns ˌɔn jʊɹ ˈoʊn kəmpjˈuːɾɚ', 'en', 'stˈæʃli tˈɜːnz ˌɛni dˈɑːkjuːmənt ˌɪntʊ ˈɔːdɪˌoʊ wˈʌns ˌɔn jʊɹ ˈoʊn kəmpjˈuːɾɚ.', 87],
  ['ðə tʃˈɜːtʃ ənd dʒˈʌdʒ — “kwˈoʊt” ,  hits ', 'en', 'ðə ʧˈɜːʧ ənd ʤˈʌʤ - "kwˈoʊt", hiʦ.', 43],
  ['gaɾ ʁega rak', 'he', 'ɡaɾ ʁeɡa ʁak.', 22],
]

describe('normalizeIpa / taggedLength', () => {
  it.each(PARITY)('matches ipa_text.py for %s', (input, lang, normalized, length) => {
    expect(normalizeIpa(input, lang)).toBe(normalized.normalize('NFD'))
    expect(taggedLength(input, lang)).toBe(length)
  })
})

describe('encodeTagged', () => {
  const vocab: Record<string, number> = { '<': 1, '>': 2, '/': 3, h: 4, e: 5, n: 6, a: 7, '.': 8 }
  it('wraps the ids in language tags and pads unknown symbols', () => {
    expect(encodeTagged('aχa', 'he', vocab)).toEqual([1, 4, 5, 2, 7, 0, 7, 8, 1, 3, 4, 5, 2])
    expect(encodeTagged('aχa', 'he', vocab)).toHaveLength(taggedLength('aχa', 'he'))
  })
})

describe('splitLatinRuns', () => {
  // ipa_text.py tag_latin_runs on the same input.
  it('reads Latin runs inside Hebrew as English', () => {
    expect(splitLatinRuns('שלחתי את זה ב-WhatsApp אתמול', 'he')).toEqual([
      { lang: 'he', text: 'שלחתי את זה ב-' },
      { lang: 'en', text: 'WhatsApp' },
      { lang: 'he', text: ' אתמול' },
    ])
    expect(splitLatinRuns('המודל ChatGPT ו-iPhone 15 Pro', 'he').filter((s) => s.lang === 'en')).toEqual([
      { lang: 'en', text: 'Chat GPT' },
      { lang: 'en', text: 'iPhone 15 Pro' },
    ])
    expect(splitLatinRuns('קפה café טוב', 'he')[1]).toEqual({ lang: 'en', text: 'cafe' })
  })
  it('leaves English text whole', () => {
    expect(splitLatinRuns('Plain English.', 'en')).toEqual([{ lang: 'en', text: 'Plain English.' }])
  })
})

describe('detectEchoLanguage', () => {
  it('reads Hebrew with English terms as Hebrew', () => {
    expect(detectEchoLanguage('שלחתי את הקובץ ב-WhatsApp ובדקתי ב-Google Drive שהכול תקין.')).toBe('he')
  })
  it('reads English prose as English', () => {
    expect(detectEchoLanguage('The contract was signed yesterday after weeks of talks between the two sides.')).toBe('en')
  })
  it('returns null for languages it does not read, and for no letters', () => {
    expect(detectEchoLanguage('Der Vertrag wurde gestern nach wochenlangen Verhandlungen unterschrieben.')).toBeNull()
    expect(detectEchoLanguage('12 345 — 67.8')).toBeNull()
  })
})

describe('splitSentences', () => {
  it('cuts on terminal marks, not inside numbers', () => {
    expect(splitSentences('הגרסה 3.5 יצאה. מה חדש?\nשורה חדשה')).toEqual(['הגרסה 3.5 יצאה.', 'מה חדש?', 'שורה חדשה'])
    expect(splitSentences('He said "stop." Then left…  ---  ')).toEqual(['He said "stop."', 'Then left…'])
  })
  // The indexed text of the repo's docs/README.md, as /api/items returns it (7 Dec 2026).
  const README = 'Stashly docs\r\n\r\nHow the code works, one page per subsystem. Day-to-day conventions are in\r\nCLAUDE.md and the skills in .claude/skills/. Pages were\r\nlast checked against main on 2026-11-12.\r\n\r\nStart here\r\n\r\n| Page | What it covers |\r\n|---|---|\r\n| project-overview.md | The stack, how a request flows |\r\n'
  it('joins hard-wrapped lines and ends a paragraph at a blank line', () => {
    expect(splitSentences(README).slice(0, 5)).toEqual([
      'Stashly docs',
      'How the code works, one page per subsystem.',
      'Day-to-day conventions are in CLAUDE.md and the skills in .claude/skills/.',
      'Pages were last checked against main on 2026-11-12.',
      'Start here',
    ])
  })
  it('reads a Markdown table row by row as its cells, skipping the rule', () => {
    expect(splitSentences(README).slice(5)).toEqual(['Page, What it covers.', 'project-overview.md, The stack, how a request flows.'])
  })
})

describe('packChunks', () => {
  const cost = (s: string) => s.length
  it('packs sentences up to the limit', () => {
    expect(packChunks(['aaaa.', 'bbbb.', 'cccc.'], cost, 11)).toEqual(['aaaa. bbbb.', 'cccc.'])
  })
  it('cuts a long sentence at a comma, then a space', () => {
    expect(packChunks(['aaa bbb, ccc ddd eee.'], cost, 9)).toEqual(['aaa bbb,', 'ccc ddd', 'eee.'])
  })
  it('keeps every chunk within the limit', () => {
    const chunks = packChunks(['x'.repeat(25)], cost, 10)
    expect(chunks.join('')).toBe('x'.repeat(25))
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(10)
  })
})

describe('limitPeak', () => {
  it('scales loud audio down to the limit and leaves quiet audio alone', () => {
    expect(Array.from(limitPeak(Float32Array.from([0.5, -1.9]))).map((v) => +v.toFixed(3))).toEqual([0.25, -0.95])
    expect(Array.from(limitPeak(Float32Array.from([0.1, -0.2])))).toEqual([Float32Array.from([0.1])[0], Float32Array.from([-0.2])[0]])
  })
})

describe('textFromChunks', () => {
  it('drops the overlap between passages and keeps pages apart', () => {
    const doc = 'First sentence here. Second sentence follows. Third one ends.'
    const chunks = [
      { content: doc.slice(0, 30), pageNum: null, charStart: 0 },
      { content: doc.slice(20, 50), pageNum: null, charStart: 20 },
      { content: doc.slice(40), pageNum: null, charStart: 40 },
    ]
    expect(textFromChunks([chunks[2], chunks[0], chunks[1]])).toBe(doc)
    expect(
      textFromChunks([
        { content: 'Page two.', pageNum: 2, charStart: 0 },
        { content: 'Page one.', pageNum: 1, charStart: 0 },
      ])
    ).toBe('Page one.\nPage two.')
  })
  it('keeps words apart where passages leave a gap between them', () => {
    expect(
      textFromChunks([
        { content: 'Hello world.', pageNum: null, charStart: 0 },
        { content: 'Next one.', pageNum: null, charStart: 13 },
      ])
    ).toBe('Hello world. Next one.')
  })
})

describe('splitSentences — table rows', () => {
  it('keeps an escaped pipe inside its cell', () => {
    // docs .claude/skills/tech-debt-item/SKILL.md, indexed: inline code's backticks are gone, \| stays.
    const text = '| Place | Shape |\n|---|---|\n| Changes row | \\| date \\| sha \\| n \\| |'
    expect(splitSentences(text)).toEqual(['Place, Shape.', 'Changes row, | date | sha | n |.'])
  })
  it('reads a table written without the outer pipes', () => {
    const text = 'Sizes\n\nName | Size\n--- | ---:\nREADME.md | 3 KB\nlogo.svg | 1 KB'
    expect(splitSentences(text)).toEqual(['Sizes', 'Name, Size.', 'README.md, 3 KB.', 'logo.svg, 1 KB.'])
  })
})
