import type { AiBackend, AiDtype } from '@/ai/models'
import type {
  SensitiveFindingInput,
  SensitiveScanStatus,
} from '@/schemas/api.schemas'

export interface ScanTextChunk {
  ord: number
  content: string
  pageNum: number | null
  charStart: number
}

export interface ScanText {
  textVersion: string | null
  truncated: boolean
  chunks: ScanTextChunk[]
  /** The lines OCR read, with their boxes; absent or empty for a file without any. */
  lines?: OcrPageLine[]
}

/** One OCR'd line (`OcrLine`): offsets into its page's text, and its box as fractions of the page. */
export interface OcrPageLine {
  pageNum: number
  ord: number
  text: string
  charStart: number
  charEnd: number
  x: number
  y: number
  w: number
  h: number
}

/**
 * GET /api/items `sensitive_scan_text`: the item's indexed text in chunk
 * order, with the text version a save passes back.
 *
 * @throws On a non-2xx response.
 */
export async function fetchScanText(
  itemId: string,
  signal: AbortSignal
): Promise<ScanText> {
  const params = new URLSearchParams({ intent: 'sensitive_scan_text', itemId })
  const res = await fetch(`/api/items?${params}`, { signal })
  if (!res.ok) throw new Error(`read scan text failed: ${res.status}`)
  return (await res.json()) as ScanText
}

export interface SaveScanInput {
  itemId: string
  status: SensitiveScanStatus
  chunksScanned: number
  detectorsVersion: number
  model: { repo: string; revision: string; file: string; dtype: AiDtype | null; backend: AiBackend } | null
  textVersion: string | null
  findings: SensitiveFindingInput[]
}

/** `conflict`: the text changed after it was read, so this scan is stale. */
export type SaveScanResult =
  { status: 'saved'; findingCount: number } | { status: 'conflict' }

/**
 * POST /api/items `save_sensitive_scan`. A plain `fetch`, never a fetcher, so
 * the page's loaders don't re-run. A 409 comes back as `conflict` rather than
 * a throw: retrying can't help, the text has to be read again.
 *
 * @throws On any other non-2xx response, so the caller can retry.
 */
export async function saveScan(
  input: SaveScanInput,
  signal: AbortSignal
): Promise<SaveScanResult> {
  const body = new FormData()
  body.append('intent', 'save_sensitive_scan')
  body.append('itemId', input.itemId)
  body.append('status', input.status)
  body.append('chunksScanned', String(input.chunksScanned))
  body.append('detectorsVersion', String(input.detectorsVersion))
  if (input.textVersion) body.append('textVersion', input.textVersion)
  if (input.model) {
    body.append('modelRepo', input.model.repo)
    body.append('modelRevision', input.model.revision)
    body.append('modelFile', input.model.file)
    if (input.model.dtype) body.append('modelDtype', input.model.dtype)
    body.append('modelBackend', input.model.backend)
  }
  body.append('findings', JSON.stringify(input.findings))
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (res.status === 409) return { status: 'conflict' }
  if (!res.ok) throw new Error(`save scan failed: ${res.status}`)
  const data = (await res.json().catch(() => null)) as {
    findingCount?: number
  } | null
  return {
    status: 'saved',
    findingCount: data?.findingCount ?? input.findings.length,
  }
}
