/**
 * The pure half of GLiNER (token-level) inference, as Tripwire runs it on
 * `onnxruntime-web` (docs/tripwire-spike.md): split text into words, build
 * the four model inputs, and decode the model's span logits into labelled
 * character ranges. No model, tokenizer, DOM or fetch here, so all of it is
 * unit-tested; the worker (`app/workers/tripwire.worker.ts`) supplies the
 * tokenizer and runs the session.
 *
 * Token-level GLiNER reads a prompt of labels followed by the text, and
 * scores every (word, label) pair three ways: start of a span, end of a span,
 * inside a span. A span is a run of words where all three agree.
 */

/**
 * GLiNER's whitespace splitter, `\w+(?:[-_]\w+)*|\S`: words (with inner `-`/`_`)
 * and single other characters. Python's `\w` covers every script and JS's is
 * ASCII-only even with `u`, so the word class is spelled out in Unicode
 * properties; with `\w`, "Müller" or any Hebrew word split into letters.
 */
const WORD_PATTERN = /[\p{L}\p{M}\p{N}_]+(?:[-_][\p{L}\p{M}\p{N}_]+)*|\S/gu

export interface GlinerWord {
  text: string
  /** Offset of the first character in the source text. */
  start: number
  /** Offset just past the last character. */
  end: number
}

/** Splits text the way GLiNER was trained to see it, keeping offsets. */
export function splitWords(text: string): GlinerWord[] {
  return [...text.matchAll(WORD_PATTERN)].map((m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }))
}

/** The token ids the prompt is built from; they come from the model's tokenizer. */
export interface GlinerSpecialTokens {
  cls: number
  sep: number
  /** `<<ENT>>`, before each label. */
  ent: number
  /** `<<SEP>>`, between the labels and the text. */
  entSep: number
}

/** The ids of `knowledgator/gliner-pii-edge-v1.0`'s tokenizer (ModernBERT, ettin). */
export const GLINER_PII_EDGE_TOKENS: GlinerSpecialTokens = {
  cls: 50281,
  sep: 50282,
  ent: 50368,
  entSep: 50369,
}

export interface GlinerInputs {
  inputIds: number[]
  /** All ones: one sequence per call, so there is no padding. */
  attentionMask: number[]
  /** 1-based word index on each word's first sub-token, 0 elsewhere. */
  wordsMask: number[]
  /** How many words of the text are in the sequence. */
  textLength: number
}

/**
 * Builds the model inputs for one text: `[CLS]`, then `<<ENT>> label` for each
 * label, `<<SEP>>`, each word tokenised on its own, `[SEP]`.
 *
 * @param tokenize - Ids for one word or label, without special tokens. With a
 *   byte-level BPE tokenizer that has `add_prefix_space`, each word becomes
 *   " word", which is how GLiNER was trained.
 * @param maxTokens - Words past this budget are dropped, and `textLength`
 *   says how many made it, so a caller can see a truncated text.
 */
export function buildGlinerInputs(
  words: readonly GlinerWord[],
  labels: readonly string[],
  tokenize: (text: string) => number[],
  special: GlinerSpecialTokens,
  maxTokens = 2048
): GlinerInputs {
  const inputIds = [special.cls]
  const wordsMask = [0]
  for (const label of labels) {
    const ids = [special.ent, ...tokenize(label)]
    inputIds.push(...ids)
    wordsMask.push(...ids.map(() => 0))
  }
  inputIds.push(special.entSep)
  wordsMask.push(0)

  let textLength = 0
  for (const word of words) {
    const ids = tokenize(word.text)
    if (ids.length === 0) continue
    // Keep room for the closing [SEP].
    if (inputIds.length + ids.length + 1 > maxTokens) break
    textLength++
    inputIds.push(...ids)
    wordsMask.push(textLength, ...ids.slice(1).map(() => 0))
  }
  inputIds.push(special.sep)
  wordsMask.push(0)

  return {
    inputIds,
    attentionMask: inputIds.map(() => 1),
    wordsMask,
    textLength,
  }
}

export interface GlinerSpan {
  /** Index into the words passed to the model. */
  startWord: number
  endWord: number
  /** Index into the labels passed to the model. */
  label: number
  /** Mean "inside" probability over the span's words, 0–1. */
  score: number
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

/**
 * Every span the logits support. `logits` is the model's `logits` output,
 * laid out `[batch, words, labels, 3]` with the last axis start, end, inside
 * (the ONNX metadata names the axes differently; read the real dims). Only
 * batch 0 is read.
 *
 * A span qualifies when its first word's start, its last word's end and every
 * word's inside probability all reach `threshold`.
 *
 * @param maxWidth - Longest span in words (the model was trained with 12).
 */
export function decodeSpans(
  logits: ArrayLike<number>,
  dims: readonly number[],
  {
    threshold = 0.5,
    maxWidth = 12,
  }: { threshold?: number; maxWidth?: number } = {}
): GlinerSpan[] {
  const [, wordCount, labelCount, parts] = dims
  if (parts !== 3)
    throw new Error(
      `GLiNER logits must end in 3 (start, end, inside), got ${parts}`
    )
  const at = (part: number, word: number, label: number) =>
    sigmoid(logits[(word * labelCount + label) * 3 + part])

  const spans: GlinerSpan[] = []
  for (let label = 0; label < labelCount; label++) {
    for (let startWord = 0; startWord < wordCount; startWord++) {
      if (at(0, startWord, label) < threshold) continue
      let insideSum = 0
      for (
        let endWord = startWord;
        endWord < wordCount && endWord < startWord + maxWidth;
        endWord++
      ) {
        const inside = at(2, endWord, label)
        // A word outside the span ends every longer span from this start.
        if (inside < threshold) break
        insideSum += inside
        if (at(1, endWord, label) >= threshold) {
          spans.push({
            startWord,
            endWord,
            label,
            score: insideSum / (endWord - startWord + 1),
          })
        }
      }
    }
  }
  return spans
}

/**
 * GLiNER's flat-NER pass: the best-scoring spans that don't overlap, in text
 * order. Two labels on the same words (a number read as both an ID and a
 * phone) keep only the likelier one.
 */
export function keepBestSpans(spans: readonly GlinerSpan[]): GlinerSpan[] {
  const kept: GlinerSpan[] = []
  for (const span of [...spans].sort((a, b) => b.score - a.score)) {
    const overlaps = kept.some(
      (k) => span.startWord <= k.endWord && k.startWord <= span.endWord
    )
    if (!overlaps) kept.push(span)
  }
  return kept.sort((a, b) => a.startWord - b.startWord)
}

export interface GlinerEntity {
  label: string
  /** Offset of the first character in the text passed to `splitWords`. */
  start: number
  end: number
  score: number
}

/** Maps word spans back to character ranges and label names. */
export function toEntities(
  spans: readonly GlinerSpan[],
  words: readonly GlinerWord[],
  labels: readonly string[]
): GlinerEntity[] {
  return spans.map((span) => ({
    label: labels[span.label],
    start: words[span.startWord].start,
    end: words[span.endWord].end,
    score: span.score,
  }))
}
