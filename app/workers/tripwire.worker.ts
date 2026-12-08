/**
 * Dedicated worker that runs Tripwire's GLiNER-PII model on ONNX Runtime Web,
 * off the main thread (docs/tripwire-spike.md).
 *
 * A worker for the same reasons as PaddleOCR's: after a GPU reset ONNX Runtime
 * on a page stays broken until a reload, and ending a worker discards its
 * whole runtime and WebGPU device, so `tripwire.ai.ts` starts a fresh one.
 * The tokenizer and the per-word bookkeeping also stay off the main thread.
 *
 * The worker schedules nothing: `tripwire.ai.ts` runs each text as one job on
 * the main-thread `ai-queue` and waits for the reply.
 *
 * Protocol: one `TripwireRequest` in, exactly one `entities` or `error` with
 * the same `id` back.
 */
import * as ort from 'onnxruntime-web/webgpu'
import { PreTrainedTokenizer } from '@huggingface/transformers'
import { TRIPWIRE_TOKENIZER } from '@/ai/features/tripwire/models'
import { loadModelFile, loadModelJson } from '@/ai/model-cache'
import { modelUrl, type AiModelSpec } from '@/ai/models'
import {
  buildGlinerInputs,
  decodeSpans,
  GLINER_PII_EDGE_TOKENS,
  keepBestSpans,
  splitWords,
  toEntities,
  type GlinerEntity,
} from '@/utils/gliner'

/**
 * Most tokens per call. The model allows 2,048; a search chunk (1,500
 * characters) is about 400, so this only cuts pathological text.
 */
const MAX_TOKENS = 1024

export type TripwireRequest = {
  id: number
  type: 'detect'
  /** The model file to run, as `pickModel` chose it. */
  model: AiModelSpec
  texts: string[]
  labels: string[]
  threshold: number
}

export type TripwireResponse =
  | {
      id: number
      type: 'entities'
      /** One list per text, offsets into that text. */
      entities: GlinerEntity[][]
      /** Set when this request loaded the model. */
      loadMs?: number
      inferMs: number
    }
  | { id: number; type: 'error'; message: string }

interface Loaded {
  key: string
  session: ort.InferenceSession
  tokenizer: PreTrainedTokenizer
}

let loaded: Promise<Loaded> | null = null

async function load(
  model: AiModelSpec
): Promise<{ value: Loaded; loadMs?: number }> {
  const key = modelUrl(model)
  if (loaded) {
    const current = await loaded
    if (current.key === key) return { value: current }
    await current.session.release().catch(() => {})
    loaded = null
  }
  const startedAt = performance.now()
  // ORT prints routine warnings (shape ops placed on the CPU) through
  // console.error, which reads as a failure.
  ort.env.logLevel = 'error'
  loaded = (async () => {
    const [bytes, tokenizerJson, tokenizerConfig] = await Promise.all([
      loadModelFile(model),
      loadModelJson<object>(TRIPWIRE_TOKENIZER.tokenizer),
      loadModelJson<object>(TRIPWIRE_TOKENIZER.config),
    ])
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: [model.backend],
      graphOptimizationLevel: 'all',
    })
    return {
      key,
      session,
      tokenizer: new PreTrainedTokenizer(tokenizerJson, tokenizerConfig),
    }
  })()
  try {
    return {
      value: await loaded,
      loadMs: Math.round(performance.now() - startedAt),
    }
  } catch (error) {
    loaded = null
    throw error
  }
}

const int64 = (values: number[]) =>
  new ort.Tensor(
    'int64',
    BigInt64Array.from(values, (v) => BigInt(v)),
    [1, values.length]
  )

async function detect(
  { session, tokenizer }: Loaded,
  text: string,
  labels: string[],
  threshold: number
): Promise<GlinerEntity[]> {
  const words = splitWords(text)
  if (words.length === 0) return []
  const inputs = buildGlinerInputs(
    words,
    labels,
    (piece) => tokenizer.encode(piece, { add_special_tokens: false }),
    GLINER_PII_EDGE_TOKENS,
    MAX_TOKENS
  )
  const out = await session.run({
    input_ids: int64(inputs.inputIds),
    attention_mask: int64(inputs.attentionMask),
    words_mask: int64(inputs.wordsMask),
    text_lengths: new ort.Tensor(
      'int64',
      BigInt64Array.from([BigInt(inputs.textLength)]),
      [1, 1]
    ),
  })
  const logits = out.logits
  const spans = keepBestSpans(
    decodeSpans(logits.data as Float32Array, logits.dims, { threshold })
  )
  logits.dispose()
  return toEntities(spans, words, labels)
}

self.onmessage = async (event: MessageEvent<TripwireRequest>) => {
  const request = event.data
  try {
    const { value, loadMs } = await load(request.model)
    const startedAt = performance.now()
    const entities: GlinerEntity[][] = []
    for (const text of request.texts) {
      entities.push(
        await detect(value, text, request.labels, request.threshold)
      )
    }
    const reply: TripwireResponse = {
      id: request.id,
      type: 'entities',
      entities,
      loadMs,
      inferMs: Math.round(performance.now() - startedAt),
    }
    self.postMessage(reply)
  } catch (error) {
    const reply: TripwireResponse = {
      id: request.id,
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    }
    self.postMessage(reply)
  }
}
