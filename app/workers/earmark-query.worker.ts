/**
 * Dedicated worker that turns the words of a sound search into a CLAP text
 * vector (Earmark, `app/ai/features/earmark/`). The server compares it with the
 * audio vectors the indexing worker stored (`searchSounds`).
 *
 * Everything here runs on WASM, on the CPU, and outside the AI queue, like
 * Tesseract: a search never takes GPU budget from OCR or embeddings, and never
 * waits behind a file being indexed. CLAP A's text tower is q8 (126.6 MB). A
 * query in Hebrew script goes through `translateQuery` first, because CLAP's
 * text side reads only English.
 *
 * Protocol: an `embed` request answers `progress` messages only if it set
 * `wantsProgress`, then exactly one `vector` or `error` with the same `id`.
 */
import {
  AutoTokenizer,
  ClapTextModelWithProjection,
  env,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type Tensor,
} from '@huggingface/transformers'
import { CLAP_TEXT_MODEL, EARMARK_DIMS } from '@/ai/features/earmark/models'
import { translateQuery } from '@/ai/features/earmark/translate-query'
import { withVerifiedFiles, type ModelDownload } from '@/ai/model-cache'
import { needsTranslation } from '@/utils/search-query'
import { createModelCache } from './ai-queue'

export type EarmarkQueryRequest = {
  type: 'embed'
  id: number
  /** The search page's query, in any language the translator reads. */
  text: string
  wantsProgress?: boolean
}

/** Which model a download belongs to. */
export type EarmarkQueryStage = 'translator' | 'text'

export type EarmarkQueryResponse =
  | {
      type: 'progress'
      id: number
      stage: EarmarkQueryStage
      progress: ModelDownload
    }
  | {
      type: 'vector'
      id: number
      /** `EARMARK_DIMS` floats, as the model gave them. */
      vector: Float32Array
      /** What CLAP read, when the query was translated; null when it read the words as typed. */
      english: string | null
      timing: { translateMs: number; embedMs: number }
    }
  | { type: 'error'; id: number; message: string }

interface TextEncoder {
  tokenizer: PreTrainedTokenizer
  model: PreTrainedModel
}

const encoder = createModelCache(
  async (report?: (progress: ModelDownload) => void): Promise<TextEncoder> => {
    const files = CLAP_TEXT_MODEL.variants[0]!
    const { repo, revision } = files[0]!
    const [tokenizer, model] = await withVerifiedFiles(env, files, report, () =>
      Promise.all([
        AutoTokenizer.from_pretrained(repo, { revision }),
        ClapTextModelWithProjection.from_pretrained(repo, {
          revision,
          device: 'wasm',
          dtype: 'q8',
        }),
      ])
    )
    return { tokenizer, model }
  },
  ({ model }) => model.dispose()
)

function post(message: EarmarkQueryResponse, transfer: Transferable[] = []) {
  ;(self as unknown as Worker).postMessage(message, transfer)
}

async function embed(request: EarmarkQueryRequest): Promise<void> {
  const { id, wantsProgress } = request
  const reporter = (stage: EarmarkQueryStage) =>
    wantsProgress
      ? (progress: ModelDownload) =>
          post({ type: 'progress', id, stage, progress })
      : undefined

  let english: string | null = null
  const translateStart = performance.now()
  if (needsTranslation(request.text)) {
    english = await translateQuery(request.text, reporter('translator'))
  }
  const translateMs = performance.now() - translateStart

  const { tokenizer, model } = await encoder.get(reporter('text'))
  const embedStart = performance.now()
  const inputs = tokenizer([english ?? request.text], {
    padding: true,
    truncation: true,
  })
  const outputs = (await model(inputs)) as Record<string, Tensor>
  const embeds = outputs.text_embeds ?? Object.values(outputs)[0]!
  const vector = Float32Array.from(
    (embeds.data as Float32Array).subarray(0, EARMARK_DIMS)
  )
  if (vector.length !== EARMARK_DIMS) {
    throw new Error(
      `CLAP gave ${vector.length} numbers, expected ${EARMARK_DIMS}`
    )
  }
  post(
    {
      type: 'vector',
      id,
      vector,
      english,
      timing: { translateMs, embedMs: performance.now() - embedStart },
    },
    [vector.buffer]
  )
}

self.addEventListener('message', (event: MessageEvent<EarmarkQueryRequest>) => {
  const request = event.data
  embed(request).catch((error: unknown) =>
    post({
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    })
  )
})
