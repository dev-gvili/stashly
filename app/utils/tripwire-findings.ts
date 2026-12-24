/**
 * Turns a stored Tripwire scan into what the share dialog lists: one row per
 * finding with a readable kind, its page, a masked value and the evidence
 * behind it. Pure: no fetch, DOM or React here, so it is unit-tested; the
 * panel (`tripwire-panel.tsx`) only renders the rows.
 *
 * The scan stores offsets, never values. The value is cut from the item's
 * indexed text (which the viewer can already read) and masked at once, so the
 * dialog never holds a whole ID or key in a rendered string.
 */
import { HIGHLIGHT_PARAM, highlightValue, PAGE_PARAM, type PageBox } from './search-evidence'
import { detectSensitive, SENSITIVE_DETECTORS_VERSION } from './sensitive-detectors'

/** How each finding kind reads in the dialog. An unknown kind shows as stored. */
const KIND_LABELS: Record<string, string> = {
  // Exact detectors (app/utils/sensitive-detectors.ts)
  'payment-card': 'Card number',
  'israeli-id': 'Israeli ID',
  iban: 'IBAN',
  'private-key': 'Private key',
  'aws-access-key': 'AWS access key',
  'github-token': 'GitHub token',
  'stripe-key': 'Stripe key',
  'google-api-key': 'Google API key',
  'slack-token': 'Slack token',
  'ai-api-key': 'AI API key',
  jwt: 'Access token (JWT)',
  'secret-assignment': 'Secret in config',
  // Model labels (app/ai/features/tripwire/run.ts)
  name: 'Name',
  'date-of-birth': 'Date of birth',
  'national-id': 'ID number',
  'passport-number': 'Passport number',
  'bank-account': 'Bank account',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

/** Most bullets a masked value shows; the length of a long value isn't the point. */
const MAX_BULLETS = 8

/**
 * Keeps the first and last character and replaces the rest with bullets, the
 * mockup's `0•••••••7`. Whitespace inside collapses first, so a card written
 * in groups masks like one written whole. Three characters or fewer become
 * bullets only: their ends would be most of the value.
 */
export function maskValue(value: string): string {
  const compact = value.replace(/\s+/g, '')
  if (compact.length <= 3) return '•'.repeat(compact.length)
  const bullets = '•'.repeat(Math.min(compact.length - 2, MAX_BULLETS))
  return `${compact[0]}${bullets}${compact[compact.length - 1]}`
}

export interface ScanChunk {
  content: string
  charStart: number
  pageNum?: number | null
}

/**
 * The text a finding points at, or null when no chunk holds all of it. A
 * finding's offset is its chunk's `charStart` plus its offset within that
 * chunk's `content` (`getSensitiveScanText`). OCR pages are chunked one page
 * at a time, so every page's offsets start at 0: a finding with a page is
 * looked up on that page only, or page 1's text would answer for page 2.
 */
export function valueAt(
  chunks: readonly ScanChunk[],
  charStart: number,
  charEnd: number,
  pageNum: number | null = null
): string | null {
  for (const chunk of chunks) {
    // A chunk that says nothing about its page (undefined) can hold any page's text.
    if (
      pageNum !== null &&
      chunk.pageNum !== undefined &&
      chunk.pageNum !== pageNum
    )
      continue
    const local = charStart - chunk.charStart
    if (local >= 0 && local + (charEnd - charStart) <= chunk.content.length) {
      return chunk.content.slice(local, local + (charEnd - charStart))
    }
  }
  return null
}

export interface StoredFinding {
  kind: string
  severity: string
  detector: string
  confidence: number | null
  pageNum: number | null
  charStart: number
  charEnd: number
}

/** One line OCR read (`OcrLine`), as `sensitive_scan_text` returns it. */
export interface OcrLineBox {
  pageNum: number
  text: string
  charStart: number
  charEnd: number
  x: number
  y: number
  w: number
  h: number
}

export interface FindingRow {
  kind: string
  label: string
  severity: 'high' | 'medium'
  pageNum: number | null
  /**
   * The query string that opens the file at this finding (`page=10`), or null
   * when the finding has no place a viewer can open at. See `findingLinkSearch`.
   */
  search: string | null
  /** Null when the text it points at is no longer in the index. */
  masked: string | null
  /** Why it was flagged: "checksum ✓", "pattern", "entropy" or "model 0.92". */
  evidence: string
}

/** The mockup's grey note after a finding. */
export function evidenceFor(
  finding: Pick<StoredFinding, 'detector' | 'confidence'>
): string {
  switch (finding.detector) {
    case 'checksum':
      return 'checksum ✓'
    case 'model':
      return finding.confidence === null
        ? 'model'
        : `model ${finding.confidence.toFixed(2)}`
    default:
      return finding.detector
  }
}

/**
 * The permalink query that opens a file at a finding, in the contract the
 * search results use (`PAGE_PARAM`, read by the PDF viewer). Only a finding
 * with a page has one.
 *
 * Findings in a file without pages get none, on purpose: a finding's offset is
 * the chunk's `charStart` plus its offset in the chunk's *trimmed* text, so it
 * is not an exact offset into the indexed text. Measured 19 Dec 2026 with the
 * app's own `chunkText` on three real files: 8 of 59 chunks of
 * `docs/local-ai-features.md`, 51 of 319 of `docs/tech-debt.md` and 1 of 6 of
 * `app/ai/README.md` start after their `charStart` (leading whitespace trimmed),
 * so a line and column worked out from it would sometimes be wrong. A text-layer
 * PDF's chunks carry no page either (its text is indexed as one body). Those
 * rows stay plain text rather than link to a guessed place.
 *
 * @example
 * findingLinkSearch({ pageNum: 10 }) // → 'page=10'
 * findingLinkSearch({ pageNum: null }) // → null
 */
export function findingLinkSearch(
  finding: { pageNum: number | null },
  box: PageBox | null = null
): string | null {
  if (finding.pageNum === null || !Number.isInteger(finding.pageNum) || finding.pageNum < 1)
    return null
  const params = new URLSearchParams({ [PAGE_PARAM]: String(finding.pageNum) })
  if (box) params.set(HIGHLIGHT_PARAM, highlightValue(box))
  return params.toString()
}

/** The page's text as far as its OCR lines say: each line at its offsets, a space in every gap. */
function pageTextOf(lines: readonly OcrLineBox[]): string | null {
  let text = ''
  for (const line of lines) {
    if (line.charStart < text.length || line.charEnd - line.charStart !== line.text.length) return null
    text += ' '.repeat(line.charStart - text.length) + line.text
  }
  return text
}

const whitespaceAsSpace = (text: string) => text.replace(/\s/g, ' ')

/**
 * The box of the OCR line a finding sits in, or null when it can't be shown to
 * be that line. A finding on a page is its chunk's `charStart` plus its offset
 * in the chunk's trimmed text, so the chunk's own start in the page's text has
 * to be found first: the page's text is put back together from its lines, the
 * chunk starts at its `charStart` plus the whitespace the chunker trimmed off,
 * and the finding's text is read there. It must equal the finding's text
 * (whitespace aside), or there is no box: a link lands on the line or not at all.
 *
 * Needs `lines` for the finding's page, which a file read by PaddleOCR since
 * the lines were kept has, and no other (Tesseract's pages, older scans).
 */
export function findingBox(
  finding: Pick<StoredFinding, 'charStart' | 'charEnd' | 'pageNum'>,
  chunks: readonly ScanChunk[],
  lines: readonly OcrLineBox[]
): PageBox | null {
  const { pageNum } = finding
  if (pageNum === null) return null
  const pageLines = lines
    .filter((line) => line.pageNum === pageNum)
    .sort((a, b) => a.charStart - b.charStart)
  if (pageLines.length === 0) return null
  const pageText = pageTextOf(pageLines)
  if (pageText === null) return null
  const length = finding.charEnd - finding.charStart
  for (const chunk of chunks) {
    if (chunk.pageNum !== undefined && chunk.pageNum !== pageNum) continue
    const local = finding.charStart - chunk.charStart
    if (local < 0 || local + length > chunk.content.length) continue
    let contentStart = chunk.charStart
    while (contentStart < pageText.length && /\s/.test(pageText[contentStart])) contentStart++
    const at = contentStart + local
    const found = pageText.slice(at, at + length)
    const value = chunk.content.slice(local, local + length)
    if (whitespaceAsSpace(found) !== whitespaceAsSpace(value)) continue
    const line = pageLines.find((l) => l.charStart <= at && at < l.charEnd)
    if (!line) continue
    return { x: line.x, y: line.y, w: line.w, h: line.h }
  }
  return null
}

/** Rows for the dialog: high severity first, then text order. */
export function toFindingRows(
  findings: readonly StoredFinding[],
  chunks: readonly ScanChunk[],
  lines: readonly OcrLineBox[] = []
): FindingRow[] {
  return [...findings]
    .sort((a, b) =>
      a.severity === b.severity
        ? a.charStart - b.charStart
        : a.severity === 'high'
          ? -1
          : 1
    )
    .map((finding) => {
      const value = valueAt(
        chunks,
        finding.charStart,
        finding.charEnd,
        finding.pageNum
      )
      return {
        kind: finding.kind,
        label: kindLabel(finding.kind),
        severity: finding.severity === 'high' ? 'high' : 'medium',
        pageNum: finding.pageNum,
        search: findingLinkSearch(finding, findingBox(finding, chunks, lines)),
        masked: value === null ? null : maskValue(value),
        evidence: evidenceFor(finding),
      }
    })
}

/**
 * Which backend a recorded model file ran on, for the "Scanned locally" chip,
 * looked up in the feature's declared models. Null when no model ran, or the
 * file is no longer declared (then the chip says nothing rather than guess).
 */
export function backendOfModelFile(
  modelFile: string | null,
  models: readonly { file: string; backend: 'webgpu' | 'wasm' }[]
): 'WebGPU' | 'WASM' | null {
  const backend = models.find((model) => model.file === modelFile)?.backend
  return backend === 'webgpu' ? 'WebGPU' : backend === 'wasm' ? 'WASM' : null
}

/**
 * Whether the share dialog scans again instead of showing the stored scan.
 * Tripwire scans only when a file is shared (owner, 13 Dec 2026), so the
 * dialog is the only place a stored scan is brought up to date:
 *
 * - older exact detectors made it (`detectorsVersion` below
 *   {@link SENSITIVE_DETECTORS_VERSION}), whatever the switch says;
 * - "Scan before sharing" is on and the stored scan ran no model (`modelFile`
 *   null: the switch was off when it was made);
 * - the switch is on and the stored scan is `partial` (the dialog closed
 *   mid-scan, the model failed, or the text was truncated, which never
 *   completes and so is read again on every open: accepted, owner 19 Dec 2026).
 */
export function needsRescan(
  stored: { status: string; detectorsVersion: number; modelFile: string | null } | null,
  withModel: boolean
): boolean {
  if (stored === null) return false
  if (stored.detectorsVersion < SENSITIVE_DETECTORS_VERSION) return true
  return withModel && (stored.modelFile === null || stored.status === 'partial')
}

/**
 * The exact detectors' findings over an item's chunks, in the stored shape, so
 * the dialog can list them the moment the text arrives while the model scan
 * (which saves the full result) is still running.
 */
export function findingsFromDetectors(
  chunks: readonly (ScanChunk & { pageNum: number | null })[]
): StoredFinding[] {
  const seen = new Set<string>()
  return chunks.flatMap((chunk) =>
    detectSensitive(chunk.content).flatMap((f) => {
      const charStart = chunk.charStart + f.start
      const key = `${chunk.pageNum ?? ''}:${f.kind}:${charStart}`
      // Search chunks overlap by 250 characters: report a value once. The
      // page is part of the key: OCR pages each start their offsets at 0.
      if (seen.has(key)) return []
      seen.add(key)
      return [
        {
          kind: f.kind,
          severity: f.severity,
          detector: f.detector,
          confidence: null,
          pageNum: chunk.pageNum,
          charStart,
          charEnd: chunk.charStart + f.end,
        },
      ]
    })
  )
}
