import { madeBy, modelUse } from '@/ai/results'
import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'
import { CAPTION_MODEL } from './models'

export interface SaveCaptionInput {
  itemId: string
  caption: string
  durationMs: number | null
}

export interface SaveCaptionResult {
  /** The server wrote it: the description was empty. */
  saved: boolean
  /**
   * The item's description after the call: the caption when written, else the
   * text that was already there. Null when the server didn't say.
   */
  description: string | null
  /** The passages to embed. */
  chunks: SearchChunkDraft[]
}

/** The `madeBy` field of a caption save: Florence-2's one variant. */
export function captionMadeBy(): string {
  return JSON.stringify(madeBy('caption', modelUse(CAPTION_MODEL.variants[0]!)))
}

/**
 * POST /api/items `save_image_caption`. The server writes the caption into
 * `Item.description` only when that is empty, and indexes it as passages.
 * A plain `fetch`, never a fetcher, so the page's loaders don't re-run.
 *
 * @throws On a non-2xx response, so the caller can retry.
 */
export async function saveCaption(
  input: SaveCaptionInput,
  signal: AbortSignal
): Promise<SaveCaptionResult> {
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
    description?: string | null
    chunks?: SearchChunkDraft[]
  } | null
  return {
    saved: data?.saved === true,
    description: typeof data?.description === 'string' && data.description ? data.description : null,
    chunks: data?.chunks ?? [],
  }
}
