import { describe, expect, it } from 'vitest'
import { decodeRenikud, normalizeHebrewGraphemes, parseRenikudMeta, readOnnxMetadata, renikudTokens, type RenikudMeta } from '../renikud'

// A small model in RenikudPlus's metadata format: 5 consonant and 4 vowel classes.
const CONS = ['∅', 'ʃ', 'l', 'm', 'χ', 'dʒ', 'ɡ']
const VOW = ['∅', 'a', 'o', 'e']
const zeros = (r: number, c: number) => Array.from({ length: r }, () => new Array(c).fill(0))
const meta: RenikudMeta = parseRenikudMeta({
  vocab: JSON.stringify({ '[UNK]': 1, ש: 5, ל: 6, ו: 7, ם: 8, ח: 9, ג: 10, ' ': 11 }),
  consonant_vocab: JSON.stringify(Object.fromEntries(CONS.map((c, i) => [i, c]))),
  vowel_vocab: JSON.stringify(Object.fromEntries(VOW.map((v, i) => [i, v]))),
  cls_token_id: '2',
  sep_token_id: '3',
  letter_consonant_constraints: JSON.stringify({ ש: [1], ל: [2], ו: [0], ם: [3], ח: [4], ג: [6, 5] }),
  geresh_map: JSON.stringify({ ג: 'dʒ' }),
  vowel_cond_consonant: JSON.stringify(zeros(CONS.length, VOW.length)),
  stress_cond_consonant: JSON.stringify(zeros(CONS.length, 2)),
  stress_cond_vowel: JSON.stringify(zeros(VOW.length, 2)),
})

/** Logits that prefer `vowel` and, where `stress`, a stressed reading; CLS and SEP rows are zero. */
function logits(rows: { vowel: string; stress?: boolean; consonant?: string }[]) {
  const t = rows.length + 2
  const consonant = new Float32Array(t * CONS.length)
  const vowel = new Float32Array(t * VOW.length)
  const stress = new Float32Array(t * 2)
  rows.forEach((r, i) => {
    const k = i + 1
    vowel[k * VOW.length + VOW.indexOf(r.vowel)] = 8
    stress[k * 2 + (r.stress ? 1 : 0)] = 4
    if (r.consonant) consonant[k * CONS.length + CONS.indexOf(r.consonant)] = 8
  })
  return { consonant, vowel, stress }
}

describe('decodeRenikud', () => {
  it('assembles consonant, stress and vowel per letter', () => {
    const { chars } = renikudTokens('שלום', meta)
    const ipa = decodeRenikud(chars, logits([{ vowel: 'a' }, { vowel: '∅' }, { vowel: 'o', stress: true }, { vowel: '∅' }]), meta)
    expect(ipa).toBe('ʃalˈom')
  })
  it('keeps a consonant the letter allows even when the logits prefer another', () => {
    const { chars } = renikudTokens('ל', meta)
    expect(decodeRenikud(chars, logits([{ vowel: 'a', consonant: 'm', stress: true }]), meta)).toBe('lˈa')
  })
  it('puts one stress per word and passes spaces through', () => {
    const { chars } = renikudTokens('לו לו', meta)
    const rows = [{ vowel: 'a', stress: true }, { vowel: 'o', stress: true }, { vowel: '∅' }, { vowel: 'a' }, { vowel: 'o', stress: true }]
    const ipa = decodeRenikud(chars, logits(rows), meta)
    expect(ipa.split(' ')).toHaveLength(2)
    for (const word of ipa.split(' ')) expect(word.match(/ˈ/g)).toHaveLength(1)
  })
  it('flips a word-final ח with a to the furtive aχ', () => {
    const { chars } = renikudTokens('לח', meta)
    expect(decodeRenikud(chars, logits([{ vowel: 'o', stress: true }, { vowel: 'a' }]), meta)).toBe('lˈoaχ')
  })
  it("reads a letter before a geresh as its geresh consonant and drops the mark", () => {
    const { chars } = renikudTokens(normalizeHebrewGraphemes('ג׳ו'), meta)
    expect(decodeRenikud(chars, logits([{ vowel: '∅' }, { vowel: '∅' }, { vowel: 'o', stress: true }]), meta)).toBe('dʒˈo')
  })
  it('refuses logits of the wrong length', () => {
    expect(() => decodeRenikud(['ל'], logits([]), meta)).toThrow(/don't match/)
  })
})

describe('readOnnxMetadata', () => {
  it('reads metadata_props and skips the other fields', () => {
    const enc = new TextEncoder()
    const entry = (k: string, v: string) => {
      const kb = enc.encode(k)
      const vb = enc.encode(v)
      return [10, kb.length, ...kb, 18, vb.length, ...vb]
    }
    const e1 = entry('vocab', '{"a":1}')
    const e2 = entry('cls_token_id', '2')
    const bytes = Uint8Array.from([8, 7, 58, 3, 1, 2, 3, 114, e1.length, ...e1, 114, e2.length, ...e2])
    expect(readOnnxMetadata(bytes)).toEqual({ vocab: '{"a":1}', cls_token_id: '2' })
  })
})
