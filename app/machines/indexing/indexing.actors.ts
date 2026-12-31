/**
 * The async steps of indexing one file, one actor per step.
 *
 * Each actor does exactly one thing: read the file, or call one endpoint, or
 * run one model. The order, the retries and what a failure means live in the
 * machines (`indexing-item.machine.ts`, `embed.machine.ts`, `ocr.machine.ts`),
 * not here.
 *
 * Every HTTP call is a plain `fetch`, never a React Router fetcher. A fetcher
 * would re-run every loader on the page after each submit, and these writes
 * happen several times per file. The one write the page shows
 * (`save_media_metadata`) is turned into a single page reload per batch by
 * `useIndexingRevalidation`.
 *
 * Convention: an actor throws when a retry could plausibly succeed (network,
 * 5xx) and returns normally otherwise.
 */
import { fromPromise } from 'xstate'
import {
  extractMediaMetadata,
  buildMediaMetadataFormData,
  type MediaMetadata,
} from '@/utils/media-metadata'
import { captionMadeBy } from '@/ai/features/caption/api'
import { madeBy, recordResult } from '@/ai/results'
import type { CaptionResult } from '@/workers/caption.ai'
import type { SearchChunkDraft } from './indexing.types'

/**
 * Reads metadata out of the file in the compute worker: image dimensions and
 * EXIF, PDF text and page count, markdown facets, audio tags. Nothing is sent
 * anywhere.
 *
 * @example
 * invoke: { src: 'readMetadataFromFile', input: ({ context }) => ({ file: context.file }) }
 */
export const readMetadataFromFile = fromPromise<MediaMetadata, { file: File }>(
  ({ input }) => extractMediaMetadata(input.file)
)

/**
 * Saves the metadata facets and the file's text, and says whether the server
 * cut that text into passages, which need vectors. Not the passages: they would
 * wait in memory for the whole upload (`EmbedJob`).
 *
 * `POST /api/items` with `intent=save_media_metadata`. `needsOcr` never reaches
 * the server: `buildMediaMetadataFormData` drops it as a client-only flag.
 *
 * @throws On a non-2xx response, so the machine's retry budget applies.
 * @example
 * invoke: { src: 'saveMetadataToServer', input: ({ context }) => ({ itemId, metadata }) }
 */
export const saveMetadataToServer = fromPromise<
  boolean,
  { itemId: string; metadata: MediaMetadata }
>(async ({ input, signal }) => {
  const body = buildMediaMetadataFormData(input.itemId, input.metadata)
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save_media_metadata failed: ${res.status}`)
  const data = (await res.json().catch(() => null)) as {
    chunks?: SearchChunkDraft[]
  } | null
  return Boolean(data?.chunks?.length)
})

/**
 * Asks the server for a file's saved passages that have no vector yet.
 *
 * `GET /api/items?intent=pending_search_embeddings&itemId=…`.
 *
 * @throws On a non-2xx response.
 * @example
 * invoke: { src: 'loadChunksToEmbed', input: ({ context }) => ({ itemId: context.itemId }) }
 */
export const loadChunksToEmbed = fromPromise<
  SearchChunkDraft[],
  { itemId: string }
>(async ({ input, signal }) => {
  const params = new URLSearchParams({ intent: 'pending_search_embeddings', itemId: input.itemId })
  const res = await fetch(`/api/items?${params}`, { signal })
  if (!res.ok) throw new Error(`pending_search_embeddings failed: ${res.status}`)
  return ((await res.json()) as { chunks: SearchChunkDraft[] }).chunks
})

/**
 * Turns each chunk's text into a 768-dimension vector on the GPU.
 *
 * Runs through the shared WebGPU queue (`ai-queue.ts`) at `'default'`
 * priority, behind search queries and alongside OCR and salient crops.
 * `embedTexts` splits the chunks into GPU calls of `EMBED_BATCH_SIZE`, each its
 * own queue job, so a 338-chunk file is 22 small calls rather than one that
 * WebGPU refuses.
 *
 * @returns One vector per chunk, in chunk order.
 * @example
 * invoke: { src: 'embedChunksOnGpu', input: ({ context }) => ({ chunks: context.chunks }) }
 */
export const embedChunksOnGpu = fromPromise<
  number[][],
  { chunks: SearchChunkDraft[] }
>(async ({ input }) => {
  const { embedTexts } = await import('@/workers/embedding.ai')
  return embedTexts(input.chunks.map((chunk) => chunk.content))
})

/**
 * Stores the vectors against their chunks.
 *
 * `POST /api/items` with `intent=save_search_chunk_embeddings`. Vectors are
 * matched to chunks by position, so the caller must only pass a vector list
 * whose length equals the chunk list's.
 *
 * @throws On a non-2xx response, so the machine's retry budget applies.
 * @example
 * invoke: { src: 'saveVectorsToServer', input: ({ context }) => ({ chunks, vectors }) }
 */
export const saveVectorsToServer = fromPromise<
  void,
  { chunks: SearchChunkDraft[]; vectors: number[][] }
>(async ({ input, signal }) => {
  await postVectors(input.chunks, input.vectors, signal)
})

/**
 * Reads a scanned PDF page by page with the OCR model, saving each page's text
 * as soon as it is read and handing the page's chunks to `onPageChunks`.
 *
 * One actor rather than a state per page on purpose: `streamOcrPdf` awaits the
 * per-page callback, so saving holds back rendering and only one decoded page
 * is in memory at a time. A page whose save fails is skipped; the pages already
 * saved stay saved. Vectors are not made here: `ocr.machine` passes each page's
 * chunks to `embed.machine`.
 *
 * @returns How many characters of text were read.
 * @example
 * invoke: { src: 'transcribeScannedPdf', input: ({ context, self }) => ({ itemId, file, onPageChunks }) }
 */
export const transcribeScannedPdf = fromPromise<
  number,
  {
    itemId: string
    file: File
    onPageChunks: (chunks: SearchChunkDraft[]) => void
  }
>(async ({ input, signal }) => {
  const { streamOcrPdf } = await import('@/utils/thumbnail-ocr')

  let lost = 0
  const result = await streamOcrPdf(input.file, async (page) => {
    if (signal.aborted) return

    const body = new FormData()
    body.append('intent', 'save_ocr_page')
    body.append('itemId', input.itemId)
    body.append('pageNum', String(page.pageNum))
    body.append('text', page.text)
    if (page.boxes?.length) body.append('lines', JSON.stringify(page.boxes))
    body.append('madeBy', JSON.stringify(madeBy('ocr', page.models)))
    const res = await fetch('/api/items', { method: 'POST', body, signal })
    if (!res.ok) {
      lost++
      return
    }

    const data = (await res.json().catch(() => null)) as {
      chunks?: SearchChunkDraft[]
    } | null
    const chunks = data?.chunks ?? []
    if (chunks.length > 0) input.onPageChunks(chunks)
  })
  if (result.complete && lost === 0 && !signal.aborted) {
    await recordResult({ itemId: input.itemId, featureId: 'ocr', models: result.models }, signal)
  }
  return result.characters
})

/**
 * Captions an image with the browser's caption model (Florence-2, in its own
 * worker, one `'background'` AI-queue job). Loaded on first use, so the model
 * client stays out of the page until an image needs it.
 *
 * Answers `{ status: 'unavailable' }` rather than throwing when this browser
 * can't caption; throws when the model or the image decode breaks.
 *
 * @example
 * invoke: { src: 'captionImageInBrowser', input: ({ context }) => ({ file: context.file }) }
 */
export const captionImageInBrowser = fromPromise<CaptionResult, { file: File }>(
  async ({ input }) => {
    const { captionImage } = await import('@/workers/caption.ai')
    return captionImage(input.file)
  }
)

/**
 * POST /api/items `save_image_caption`. The server writes the caption into
 * `Item.description` only when that is empty, and indexes it.
 *
 * @returns Whether it was written, and the passages to embed.
 * @throws On a non-2xx response, so the machine can retry.
 */
export const saveCaptionToServer = fromPromise<
  { saved: boolean; chunks: SearchChunkDraft[] },
  { itemId: string; caption: string; durationMs: number | null }
>(async ({ input, signal }) => {
  const body = new FormData()
  body.append('intent', 'save_image_caption')
  body.append('itemId', input.itemId)
  body.append('caption', input.caption)
  if (input.durationMs !== null) body.append('durationMs', String(Math.round(input.durationMs)))
  body.append('madeBy', captionMadeBy())
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save caption failed: ${res.status}`)
  const data = (await res.json().catch(() => null)) as {
    saved?: boolean
    chunks?: SearchChunkDraft[]
  } | null
  return { saved: data?.saved === true, chunks: data?.chunks ?? [] }
})

/**
 * Sends `{ chunkId, vector }` pairs to `save_search_chunk_embeddings`.
 *
 * @param chunks - The chunks, in the same order as `vectors`.
 * @param vectors - One vector per chunk.
 * @param signal - Aborts the request when the machine stops.
 * @throws On a non-2xx response.
 */
async function postVectors(
  chunks: SearchChunkDraft[],
  vectors: number[][],
  signal: AbortSignal
): Promise<void> {
  const payload = chunks.map((chunk, i) => ({
    chunkId: chunk.id,
    vector: vectors[i],
  }))
  const body = new FormData()
  body.append('intent', 'save_search_chunk_embeddings')
  body.append('embeddings', JSON.stringify(payload))
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save embeddings failed: ${res.status}`)
}
