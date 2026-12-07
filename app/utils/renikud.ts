/**
 * RenikudPlus Hebrew G2P, the pure half: tokens in, IPA out. A port of
 * `renikud_onnx.py` (RenikudPlus 0.5, MIT; weights Apache-2.0 at
 * notmax123/RenikudPlus@679c56c), exact cascade MAP decode. The model run is in
 * `echo.worker.ts`; digits must be spelled out before `renikudTokens`.
 */

const ALEF = 0x05d0
const TAF = 0x05ea
const NEG = -1e30
const STRESS = 'ˈ'

const isHebrew = (c: string) => {
  const o = c.codePointAt(0) ?? 0
  return o >= ALEF && o <= TAF
}

/** What the model file's metadata carries (`custom_metadata_map`). */
export interface RenikudMeta {
  vocab: Record<string, number>
  consonantVocab: Record<number, string>
  vowelVocab: Record<number, string>
  clsId: number
  sepId: number
  letterConstraints: Record<string, number[]>
  gereshMap: Record<string, string>
  /** [C][V], [C][2], [V][2]: the cascade heads' conditioning columns. */
  vowelCondConsonant: number[][]
  stressCondConsonant: number[][]
  stressCondVowel: number[][]
  condSoftmax: boolean
}

/** Parses the model's metadata strings. @throws When the exact-MAP columns are missing. */
export function parseRenikudMeta(meta: Record<string, string>): RenikudMeta {
  const json = <T>(key: string): T => {
    if (!(key in meta)) throw new Error(`RenikudPlus model has no "${key}" metadata`)
    return JSON.parse(meta[key]) as T
  }
  const byNumber = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [Number(k), v]))
  return {
    vocab: json('vocab'),
    consonantVocab: byNumber(json('consonant_vocab')),
    vowelVocab: byNumber(json('vowel_vocab')),
    clsId: Number(meta.cls_token_id),
    sepId: Number(meta.sep_token_id),
    letterConstraints: json('letter_consonant_constraints'),
    gereshMap: meta.geresh_map ? json('geresh_map') : {},
    vowelCondConsonant: json('vowel_cond_consonant'),
    stressCondConsonant: json('stress_cond_consonant'),
    stressCondVowel: json('stress_cond_vowel'),
    condSoftmax: (meta.cascade_cond ?? 'softmax') === 'softmax',
  }
}

/** Geresh and gershayim variants folded to ' and " (`normalize_graphemes`), then NFD. */
export function normalizeHebrewGraphemes(text: string): string {
  return text.replace(/[׳'`´]/g, "'").replace(/[״"“”]/g, '"').normalize('NFD')
}

/** Model input for `text` (already normalised): one token per code point between CLS and SEP. */
export function renikudTokens(text: string, meta: RenikudMeta): { chars: string[]; ids: number[] } {
  const chars = Array.from(text)
  const unk = meta.vocab['[UNK]'] ?? 0
  return { chars, ids: [meta.clsId, ...chars.map((c) => meta.vocab[c] ?? unk), meta.sepId] }
}

function softmax(row: ArrayLike<number>): number[] {
  let max = -Infinity
  for (let i = 0; i < row.length; i++) max = Math.max(max, row[i])
  const e = Array.from(row, (x) => Math.exp(x - max))
  const sum = e.reduce((a, b) => a + b, 0)
  return e.map((x) => x / sum)
}

function logSoftmax(row: number[]): number[] {
  const max = Math.max(...row)
  let sum = 0
  for (const x of row) sum += Math.exp(x - max)
  const log = Math.log(sum)
  return row.map((x) => x - max - log)
}

/** Logits for one sequence, row-major `[tokens][classes]`. */
export interface RenikudLogits {
  consonant: Float32Array
  vowel: Float32Array
  stress: Float32Array
}

/**
 * IPA for `chars` from the model's logits (`_exact_map` + assembly): the
 * best consonant, vowel and stress per letter under the letter's allowed
 * consonants and one stress per word, decoded jointly.
 */
export function decodeRenikud(chars: string[], logits: RenikudLogits, meta: RenikudMeta): string {
  const wvc = meta.vowelCondConsonant
  const wsc = meta.stressCondConsonant
  const wsv = meta.stressCondVowel
  const C = wvc.length
  const V = wvc[0].length
  const tokens = chars.length + 2
  if (logits.consonant.length !== tokens * C || logits.vowel.length !== tokens * V || logits.stress.length !== tokens * 2) {
    throw new Error(`RenikudPlus logits don't match ${tokens} tokens`)
  }
  const bestUnstressed = new Float64Array(tokens).fill(NEG)
  const bestStressed = new Float64Array(tokens).fill(NEG)
  const argUnstressed = new Int32Array(tokens)
  const argStressed = new Int32Array(tokens)
  for (let t = 1; t < tokens - 1; t++) {
    const cl = logits.consonant.subarray(t * C, t * C + C)
    const vl = logits.vowel.subarray(t * V, t * V + V)
    const sl = logits.stress.subarray(t * 2, t * 2 + 2)
    const condC = meta.condSoftmax ? softmax(cl) : oneHot(cl)
    const condV = meta.condSoftmax ? softmax(vl) : oneHot(vl)
    const baseV = Array.from(vl, (x, v) => x - condC.reduce((a, p, c) => a + p * wvc[c][v], 0))
    const baseS = [0, 1].map((k) => sl[k] - condC.reduce((a, p, c) => a + p * wsc[c][k], 0) - condV.reduce((a, p, v) => a + p * wsv[v][k], 0))
    const logC = logSoftmax(Array.from(cl))
    const ch = chars[t - 1]
    const allowed = isHebrew(ch) ? new Set(meta.letterConstraints[ch] ?? []) : null
    for (let c = 0; c < C; c++) {
      if (allowed && !allowed.has(c)) continue
      const logV = logSoftmax(baseV.map((x, v) => x + wvc[c][v]))
      for (let v = 0; v < V; v++) {
        const logS = logSoftmax([baseS[0] + wsc[c][0] + wsv[v][0], baseS[1] + wsc[c][1] + wsv[v][1]])
        const e = logC[c] + logV[v]
        if (e + logS[0] > bestUnstressed[t]) {
          bestUnstressed[t] = e + logS[0]
          argUnstressed[t] = c * V + v
        }
        if (v !== 0 && e + logS[1] > bestStressed[t]) {
          bestStressed[t] = e + logS[1]
          argStressed[t] = c * V + v
        }
      }
    }
  }
  const stressed = new Set<number>()
  for (const m of chars.join('').matchAll(/\S+/gu)) {
    const start = Array.from(chars.join('').slice(0, m.index)).length
    const length = Array.from(m[0]).length
    let best = -1
    let bestGain = -Infinity
    for (let i = start; i < start + length; i++) {
      const t = i + 1
      if (!isHebrew(chars[i]) || bestStressed[t] <= NEG / 2) continue
      const gain = bestStressed[t] - bestUnstressed[t]
      if (gain > bestGain) {
        bestGain = gain
        best = t
      }
    }
    if (best >= 0) stressed.add(best)
  }
  let out = ''
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    if (!isHebrew(ch)) {
      if (ch !== "'" && ch !== '"') out += ch
      continue
    }
    const t = i + 1
    const stress = stressed.has(t)
    const flat = stress ? argStressed[t] : argUnstressed[t]
    let consonant = meta.consonantVocab[Math.floor(flat / V)] ?? '∅'
    if (meta.gereshMap[ch] && chars[i + 1] === "'") consonant = meta.gereshMap[ch]
    const vowel = meta.vowelVocab[flat % V] ?? '∅'
    const wordFinal = i + 1 >= chars.length || !/\p{L}/u.test(chars[i + 1])
    if (ch === 'ח' && wordFinal && vowel === 'a') out += `${stress ? STRESS : ''}aχ`
    else out += (consonant !== '∅' ? consonant : '') + (stress && vowel !== '∅' ? STRESS : '') + (vowel !== '∅' ? vowel : '')
  }
  return out
}

function oneHot(row: ArrayLike<number>): number[] {
  let arg = 0
  for (let i = 1; i < row.length; i++) if (row[i] > row[arg]) arg = i
  return Array.from(row, (_, i) => (i === arg ? 1 : 0))
}

/**
 * `ModelProto.metadata_props` (field 14) of an ONNX file, read without parsing
 * the graph: ONNX Runtime Web doesn't expose a model's custom metadata.
 */
export function readOnnxMetadata(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  const decoder = new TextDecoder()
  let p = 0
  const varint = (): number => {
    let result = 0
    let shift = 0
    let b: number
    do {
      if (p >= bytes.length) throw new Error('ONNX file ends inside a varint')
      b = bytes[p++]
      result += (b & 0x7f) * 2 ** shift
      shift += 7
    } while (b & 0x80)
    return result
  }
  while (p < bytes.length) {
    const key = varint()
    const field = Math.floor(key / 8)
    const wire = key % 8
    if (wire === 0) varint()
    else if (wire === 1) p += 8
    else if (wire === 5) p += 4
    else if (wire === 2) {
      const length = varint()
      const end = p + length
      if (field === 14) {
        let k = ''
        let v = ''
        while (p < end) {
          const entryKey = varint()
          const len = varint()
          const s = decoder.decode(bytes.subarray(p, p + len))
          p += len
          if (entryKey >> 3 === 1) k = s
          else if (entryKey >> 3 === 2) v = s
        }
        out[k] = v
      }
      p = end
    } else throw new Error(`ONNX file has wire type ${wire}`)
  }
  return out
}
