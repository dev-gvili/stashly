import { madeBy, type AiModelUse } from '@/ai/results'
import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'
import type { PageLineBox } from '@/utils/paddle-ocr'

export interface SaveOcrPageInput {
  itemId: string
  pageNum: number
  text: string
  /** The page's lines and their boxes, when PaddleOCR read it. */
  boxes?: PageLineBox[]
  /** The model files the run has used so far. */
  models: AiModelUse[]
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
  if (input.boxes?.length) body.append('lines', JSON.stringify(input.boxes))
  body.append('madeBy', JSON.stringify(madeBy('ocr', input.models)))
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save OCR page ${input.pageNum} failed: ${res.status}`)
  const data = (await res.json().catch(() => null)) as { chunks?: SearchChunkDraft[] } | null
  return { chunks: data?.chunks ?? [] }
}
