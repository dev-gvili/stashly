import { describe, expect, it } from 'vitest'
import {
  buildGlinerInputs,
  decodeSpans,
  GLINER_PII_EDGE_TOKENS as T,
  keepBestSpans,
  splitWords,
  toEntities,
  type GlinerSpan,
} from '../gliner'

/** A stand-in tokenizer: one id per character, so sub-token counts are predictable. */
const charTokenize = (text: string) => [...text].map((ch) => ch.charCodeAt(0))

/**
 * Logits for `words` × `labels` where the listed spans are on (logit +6,
 * probability ~0.998) and everything else off (−6), in the model's
 * `[batch, words, labels, 3]` layout.
 */
function logitsFor(
  words: number,
  labels: number,
  on: { from: number; to: number; label: number }[]
) {
  const data = new Float32Array(words * labels * 3).fill(-6)
  const set = (part: number, word: number, label: number) =>
    (data[(word * labels + label) * 3 + part] = 6)
  for (const { from, to, label } of on) {
    set(0, from, label)
    set(1, to, label)
    for (let w = from; w <= to; w++) set(2, w, label)
  }
  return { data, dims: [1, words, labels, 3] }
}

describe('splitWords', () => {
  it('keeps offsets and splits punctuation off, as GLiNER does', () => {
    expect(splitWords('Dana Levi, ID 039337423.')).toEqual([
      { text: 'Dana', start: 0, end: 4 },
      { text: 'Levi', start: 5, end: 9 },
      { text: ',', start: 9, end: 10 },
      { text: 'ID', start: 11, end: 13 },
      { text: '039337423', start: 14, end: 23 },
      { text: '.', start: 23, end: 24 },
    ])
  })

  it('keeps inner dashes and underscores in one word', () => {
    expect(splitWords('052-555-1234 api_key').map((w) => w.text)).toEqual([
      '052-555-1234',
      'api_key',
    ])
  })

  it("keeps non-ASCII words whole, as Python's \\w does", () => {
    expect(splitWords('תעודת זהות').map((w) => w.text)).toEqual([
      'תעודת',
      'זהות',
    ])
    expect(splitWords('Jürgen Müller-Lüdenscheid').map((w) => w.text)).toEqual([
      'Jürgen',
      'Müller-Lüdenscheid',
    ])
  })
})

describe('buildGlinerInputs', () => {
  it('lays out [CLS] <<ENT>> label… <<SEP>> words [SEP] with a 1-based words mask', () => {
    const words = splitWords('ab c')
    const inputs = buildGlinerInputs(words, ['x'], charTokenize, T)
    expect(inputs.inputIds).toEqual([
      T.cls,
      T.ent,
      120,
      T.entSep,
      97,
      98,
      99,
      T.sep,
    ])
    expect(inputs.wordsMask).toEqual([0, 0, 0, 0, 1, 0, 2, 0])
    expect(inputs.attentionMask).toEqual(inputs.inputIds.map(() => 1))
    expect(inputs.textLength).toBe(2)
  })

  it('drops the words past the token budget and says how many fit', () => {
    const words = splitWords('aaa bbb ccc')
    // [CLS] <<ENT>> x <<SEP>> = 4, then 3 per word, then [SEP]: 11 fits two words.
    const inputs = buildGlinerInputs(words, ['x'], charTokenize, T, 11)
    expect(inputs.textLength).toBe(2)
    expect(inputs.inputIds).toHaveLength(11)
    expect(inputs.inputIds.at(-1)).toBe(T.sep)
  })
})

describe('decodeSpans', () => {
  it('finds a single-word and a multi-word span with their labels', () => {
    const { data, dims } = logitsFor(5, 2, [
      { from: 0, to: 1, label: 0 },
      { from: 4, to: 4, label: 1 },
    ])
    const spans = decodeSpans(data, dims)
    expect(
      spans.map(({ startWord, endWord, label }) => ({
        startWord,
        endWord,
        label,
      }))
    ).toEqual([
      { startWord: 0, endWord: 1, label: 0 },
      { startWord: 4, endWord: 4, label: 1 },
    ])
    expect(spans[0].score).toBeCloseTo(0.9975, 3)
  })

  it('stops a span at a word that is not inside it', () => {
    const { data, dims } = logitsFor(4, 1, [{ from: 0, to: 3, label: 0 }])
    data[(2 * 1 + 0) * 3 + 2] = -6 // word 2 no longer inside
    expect(decodeSpans(data, dims)).toEqual([])
  })

  it('ignores spans longer than maxWidth', () => {
    const { data, dims } = logitsFor(5, 1, [{ from: 0, to: 4, label: 0 }])
    expect(decodeSpans(data, dims, { maxWidth: 4 })).toEqual([])
    expect(decodeSpans(data, dims, { maxWidth: 5 })).toHaveLength(1)
  })

  it('applies the threshold', () => {
    const { data, dims } = logitsFor(1, 1, [{ from: 0, to: 0, label: 0 }])
    data.fill(0) // every probability exactly 0.5
    expect(decodeSpans(data, dims, { threshold: 0.5 })).toHaveLength(1)
    expect(decodeSpans(data, dims, { threshold: 0.51 })).toEqual([])
  })

  it('rejects logits that are not [batch, words, labels, 3]', () => {
    expect(() => decodeSpans(new Float32Array(4), [1, 2, 2, 1])).toThrow(
      /must end in 3/
    )
  })
})

describe('keepBestSpans', () => {
  it('keeps the likelier of two labels on the same words, in text order', () => {
    const spans: GlinerSpan[] = [
      { startWord: 4, endWord: 4, label: 1, score: 0.6 },
      { startWord: 4, endWord: 4, label: 2, score: 0.9 },
      { startWord: 0, endWord: 1, label: 0, score: 0.8 },
    ]
    expect(keepBestSpans(spans)).toEqual([
      { startWord: 0, endWord: 1, label: 0, score: 0.8 },
      { startWord: 4, endWord: 4, label: 2, score: 0.9 },
    ])
  })

  it('drops a span that partly overlaps a better one', () => {
    const spans: GlinerSpan[] = [
      { startWord: 0, endWord: 2, label: 0, score: 0.9 },
      { startWord: 2, endWord: 3, label: 1, score: 0.7 },
    ]
    expect(keepBestSpans(spans)).toEqual([spans[0]])
  })
})

describe('toEntities', () => {
  it('maps word spans back to character ranges of the source text', () => {
    const text = 'Invoice for Dana Levi, ID 039337423'
    const words = splitWords(text)
    const entities = toEntities(
      [
        { startWord: 2, endWord: 3, label: 0, score: 0.92 },
        { startWord: 6, endWord: 6, label: 1, score: 0.87 },
      ],
      words,
      ['name', 'national id number']
    )
    expect(entities.map((e) => [e.label, text.slice(e.start, e.end)])).toEqual([
      ['name', 'Dana Levi'],
      ['national id number', '039337423'],
    ])
  })
})
