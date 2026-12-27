/**
 * Dedicated worker that runs the text-embedding model
 * (`Xenova/all-mpnet-base-v2`, WebGPU, q4) off the main thread.
 *
 * It used to run on the page: loading the model and setting up its ONNX
 * session was a 1,451 ms main-thread long task, followed by a 766 ms one,
 * in every tab that embedded anything (measured 2026-09-25, docs/tasks-done.md). Here
 * that work blocks only this worker.
 *
 * The worker does not schedule anything. `embedding.ai.ts` still runs each
 * batch as a job on the main-thread `ai-queue`, which waits for this worker's
 * reply, so only one AI job touches a GPU at a time across the page and its
 * workers.
 *
 * Protocol: one `EmbeddingRequest` in, `progress` messages only if it set
 * `wantsProgress` and loaded the model, then exactly one `result` or `error`
 * with the same `id`.
 */
import {
  AutoModel,
  AutoTokenizer,
  env,
  FeatureExtractionPipeline,
} from '@huggingface/transformers'
import { EMBEDDING, EMBEDDING_MODEL } from '@/ai/embedding-model'
import { withVerifiedFiles, type ModelDownload } from '@/ai/model-cache'
import { createModelCache } from './ai-queue'

/** Embed at most `EMBED_BATCH_SIZE` texts; the caller does the batching. */
export interface EmbeddingRequest {
  id: number
  texts: string[]
  /**
   * The caller listens for model download progress. Without it the worker
   * sends none: transformers.js reports every downloaded chunk, which was
   * 1,976-3,879 messages per model load, all dropped on the page because no
   * caller passed `onProgress` (grid trace, 14 Nov 2026).
   */
  wantsProgress?: boolean
}

export type EmbeddingResponse =
  /** Model download progress, forwarded to the caller's `onProgress`. */
  | { type: 'progress'; id: number; progress: unknown }
  /** One 768-dim, L2-normalised vector per text, in input order. */
  | { type: 'result'; id: number; vectors: number[][] }
  | { type: 'error'; id: number; message: string }

/**
 * Loads the model on first use. Download progress is reported against the
 * request that triggered the load, and only if that request asked for it.
 * A failed load is forgotten, so the next request retries it instead of
 * replaying the rejection until the idle release ends this worker.
 *
 * Built from its parts rather than with `pipeline()`, which reads `config.json`
 * from `main` whatever `revision` says (transformers.js 4.3.0).
 */
const model = createModelCache(
  async (requestId: number, wantsProgress: boolean) => {
    const report = wantsProgress
      ? (progress: ModelDownload) =>
          post({ type: 'progress', id: requestId, progress: { status: 'progress', ...progress } })
      : undefined
    const { repo, revision } = EMBEDDING
    const options = { revision }
    const [tokenizer, loaded] = await withVerifiedFiles(env, EMBEDDING_MODEL.variants[0]!, report, () =>
      Promise.all([
        AutoTokenizer.from_pretrained(repo, options),
        AutoModel.from_pretrained(repo, { ...options, device: 'webgpu', dtype: 'q4' }),
      ])
    )
    return new FeatureExtractionPipeline({
      task: 'feature-extraction',
      model: loaded,
      tokenizer,
    })
  },
  (extractor) => extractor.dispose()
)

function post(message: EmbeddingResponse) {
  ;(self as unknown as Worker).postMessage(message)
}

/**
 * Runs the model once and reshapes its flat output into one vector per text.
 * Mean pooling + L2 normalisation, so vectors compare by dot product.
 */
async function embed(
  id: number,
  texts: string[],
  wantsProgress: boolean
): Promise<number[][]> {
  const extractor = await model.get(id, wantsProgress)
  let output
  try {
    output = await extractor(texts, { pooling: 'mean', normalize: true })
  } catch (err) {
    // A lost device drops the model; the next request loads a fresh one.
    model.failed(err)
    throw err
  }

  // Output shape: [batchSize, 768] flattened. Reshape via dims.
  const dims = output.dims
  const data = output.data as Float32Array
  if (dims.length === 1) {
    // Single-input case (rare — depends on Transformers.js version)
    return [Array.from(data)]
  }
  const [batchSize, vecSize] = dims
  const vectors: number[][] = []
  for (let i = 0; i < batchSize; i++) {
    const start = i * vecSize
    vectors.push(Array.from(data.subarray(start, start + vecSize)))
  }
  return vectors
}

self.onmessage = async (event: MessageEvent<EmbeddingRequest>) => {
  const { id, texts, wantsProgress = false } = event.data
  try {
    post({ type: 'result', id, vectors: await embed(id, texts, wantsProgress) })
  } catch (err) {
    post({
      type: 'error',
      id,
      message: err instanceof Error ? err.message : String(err),
    })
  }
}
