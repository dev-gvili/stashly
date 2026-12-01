import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'

export interface SaveOcrPageInput {
  itemId: string
  pageNum: number
  text: string
}

export interface SaveOcrPageResult {
  /** The page's passages, to embed. */
  chunks: SearchChunkDraft[]
}

/**
 * POST /api/items `save_ocr_page`: stores one page's text and indexes it as
 * passages. A plain `fetch`, never a fetcher, so the page's loaders don't
 * re-run (the intent is in `SEARCH_INDEX_INTENTS`).
 *
 * @throws On a non-2xx response, so the caller can retry.
 */
export async function saveOcrPage(
  input: SaveOcrPageInput,
  signal: AbortSignal
): Promise<SaveOcrPageResult> {
  const body = new FormData()
  body.append('intent', 'save_ocr_page')
  body.append('itemId', input.itemId)
  body.append('pageNum', String(input.pageNum))
  body.append('text', input.text)
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save OCR page ${input.pageNum} failed: ${res.status}`)
  const data = (await res.json().catch(() => null)) as { chunks?: SearchChunkDraft[] } | null
  return { chunks: data?.chunks ?? [] }
}
