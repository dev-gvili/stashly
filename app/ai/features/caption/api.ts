import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'

export interface SaveCaptionInput {
  itemId: string
  caption: string
  durationMs: number | null
}

export interface SaveCaptionResult {
  /** The server wrote it: the description was empty. */
  saved: boolean
  /** The passages to embed. */
  chunks: SearchChunkDraft[]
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
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save caption failed: ${res.status}`)
  const data = (await res.json().catch(() => null)) as {
    saved?: boolean
    chunks?: SearchChunkDraft[]
  } | null
  return { saved: data?.saved === true, chunks: data?.chunks ?? [] }
}
