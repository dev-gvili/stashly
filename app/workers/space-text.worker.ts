/**
 * Dedicated worker for One Space's text model (EmbeddingGemma 2, WebGPU, q4).
 *
 * Like `embedding.worker.ts` it schedules nothing: `space-text.ai.ts` runs each
 * request as one job on the page's `ai-queue`. One request in, exactly one
 * `result` or `error` with the same `id` out.
 */
import { AutoConfig, AutoModel, AutoTokenizer, env } from '@huggingface/transformers'
import { withVerifiedFiles } from '@/ai/model-cache'
import { SPACE_TEXT, SPACE_TEXT_MODEL } from '@/ai/space-model'
import { createModelCache } from './ai-queue'

export interface SpaceTextRequest {
  id: number
  /** Prompts, already built (`spaceQueryPrompt`, `spacePassagePrompt`). */
  prompts: string[]
}

export type SpaceTextResponse =
  /** One 768-dim, L2-normalised vector per prompt, in order. */
  | { type: 'result'; id: number; vectors: number[][] }
  | { type: 'error'; id: number; message: string }

/** A 1,500-character Hebrew passage is at most 748 tokens (121 measured). */
const MAX_TOKENS = 1_024

const model = createModelCache(
  async () => {
    const { repo, revision } = SPACE_TEXT
    return withVerifiedFiles(env, SPACE_TEXT_MODEL.variants[0]!, undefined, async () => {
      const config = await AutoConfig.from_pretrained(repo, { revision })
      // Without these two the picture and sound halves are loaded as well.
      Object.assign(config, { vision_config: null, audio_config: null })
      const [tokenizer, loaded] = await Promise.all([
        AutoTokenizer.from_pretrained(repo, { revision }),
        AutoModel.from_pretrained(repo, { revision, config, device: 'webgpu', dtype: 'q4' }),
      ])
      return { tokenizer, loaded }
    })
  },
  ({ loaded }) => loaded.dispose()
)

const post = (message: SpaceTextResponse) => (self as unknown as Worker).postMessage(message)

self.onmessage = async ({ data }: MessageEvent<SpaceTextRequest>) => {
  const { id, prompts } = data
  try {
    const { tokenizer, loaded } = await model.get()
    const inputs = tokenizer(prompts, { padding: true, truncation: true, max_length: MAX_TOKENS })
    const { sentence_embedding } = await loaded(inputs)
    post({ type: 'result', id, vectors: sentence_embedding.tolist() })
  } catch (err) {
    model.failed(err)
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) })
  }
}
